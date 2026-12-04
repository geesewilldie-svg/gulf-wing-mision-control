import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { validateCandidate } from "../../foundation/candidate";
import { durationTaskMinutes } from "../../foundation/duration-task";
import duration from "../../foundation/task-duration-contract.json";
import type { Scope, TaskState } from "../../foundation/contracts";
import { SyncError } from "../sync-store";
import { event, policy, transaction, withStore } from "./store";
import { savedCandidate } from "./candidate-validation";
import { eligiblePackage, executeUtility } from "./utility-activation";

type TaskRow = {
  id: string;
  request: string;
  mode: string;
  scope: Scope;
  state: TaskState;
  revision: number;
  output: string;
  reason: string;
};

type PackageSelection = {
  taskId: string;
  taskRevision: number;
  packageId: string;
  packageRevision: number;
};

type ResumeInput = PackageSelection & {
  policyRevision: number;
  confirmResume: true;
};

function taskRow(db: DatabaseSync, id: string) {
  return db
    .prepare(
      "SELECT id,request,mode,scope,state,revision,output,reason FROM tasks WHERE id=?",
    )
    .get(id) as TaskRow | undefined;
}

function requireWaitingTask(db: DatabaseSync, input: PackageSelection) {
  const task = taskRow(db, input.taskId);
  const minutes = task ? durationTaskMinutes(task.request) : null;
  if (
    !task ||
    task.mode !== "development" ||
    task.state !== "waiting" ||
    task.revision !== input.taskRevision ||
    minutes === null
  )
    throw new SyncError(
      409,
      "The waiting task or its duration request changed.",
    );

  const { p, candidate } = eligiblePackage(
    db,
    input.packageId,
    task.scope,
    duration.id,
  );
  if (
    p.task_id !== task.id ||
    p.revision !== input.packageRevision ||
    p.candidate_hash !== savedCandidate(task.output, task.id).hash
  )
    throw new SyncError(
      409,
      "The archived formatter does not match this task.",
    );

  if (
    p.task_revision !== task.revision &&
    !db
      .prepare(
        `SELECT id FROM utility_runs WHERE package_id=? AND profile_id=? AND state='rolled-back'
      AND json_extract(report,'$.taskRevision')=?`,
      )
      .get(p.id, duration.id, task.revision - 2)
  )
    throw new SyncError(
      409,
      "The archive belongs to an earlier task revision.",
    );

  return { task, minutes, candidate, manifestHash: p.manifest_hash as string };
}

function requireResume(db: DatabaseSync, input: ResumeInput) {
  const currentPolicy = policy(db);
  if (
    !currentPolicy.planningEnabled ||
    currentPolicy.revision !== input.policyRevision
  )
    throw new SyncError(
      409,
      "Local planning policy changed. Review before resuming.",
    );

  return requireWaitingTask(db, input);
}

export async function resumeTaskDuration(
  input: ResumeInput,
  signal?: AbortSignal,
) {
  if (
    input.confirmResume !== true ||
    typeof input.taskId !== "string" ||
    typeof input.packageId !== "string" ||
    !Number.isSafeInteger(input.taskRevision) ||
    !Number.isSafeInteger(input.packageRevision) ||
    !Number.isSafeInteger(input.policyRevision)
  )
    throw new SyncError(
      400,
      "Confirm the current task and archived duration formatter.",
    );

  if (signal?.aborted) throw new SyncError(409, "The request was cancelled.");
  const ticket = withStore((db) =>
    transaction(db, () => {
      const alreadyApplied = db
        .prepare(
          `SELECT r.id FROM utility_runs r JOIN candidate_packages p ON p.id=r.package_id
        JOIN tasks t ON t.id=p.task_id WHERE r.package_id=? AND r.profile_id=?
        AND t.id=? AND t.state='completed' AND t.revision=? AND r.state='passed'
        AND json_extract(r.report,'$.taskRevision')=?
        AND json_extract(r.report,'$.packageRevision')=?
        AND json_extract(r.report,'$.policyRevision')=?`,
        )
        .get(
          input.packageId,
          duration.id,
          input.taskId,
          input.taskRevision + 1,
          input.taskRevision,
          input.packageRevision,
          input.policyRevision,
        );
      if (alreadyApplied) return null;

      const current = requireResume(db, input);
      if (
        db
          .prepare(
            `SELECT 1 FROM utility_runs WHERE state='running'
       UNION ALL SELECT 1 FROM candidate_test_runs WHERE state='running'
       UNION ALL SELECT 1 FROM candidate_verifications WHERE state='running' LIMIT 1`,
          )
          .get()
      )
        throw new SyncError(409, "An isolated operation is already running.");

      const id = randomUUID(),
        now = new Date().toISOString();
      db.prepare(
        "INSERT INTO utility_runs VALUES(?,?,?,0,?,'running',?,?,?)",
      ).run(
        id,
        current.task.scope,
        duration.id,
        input.packageId,
        JSON.stringify({
          source: "task-duration",
          manifestHash: current.manifestHash,
          taskRevision: input.taskRevision,
          packageRevision: input.packageRevision,
          policyRevision: input.policyRevision,
        }),
        now,
        now,
      );
      return { id, ...current };
    }),
  );
  if (!ticket) return;

  let result: string | undefined;
  try {
    result = await executeUtility(
      ticket.candidate,
      ticket.minutes,
      signal,
      duration.id,
    );
  } catch {
    // Retain a bounded outcome below without recording guest errors.
  }
  let state;
  try {
    state = withStore((db) =>
      transaction(db, () => {
        const run = db
          .prepare("SELECT state FROM utility_runs WHERE id=?")
          .get(ticket.id);
        if (run?.state !== "running") return "interrupted";

        let status = signal?.aborted
          ? "interrupted"
          : result === undefined
            ? "error"
            : "passed";
        try {
          if (requireResume(db, input).manifestHash !== ticket.manifestHash)
            status = "stale";
        } catch {
          status = "stale";
        }
        const now = new Date().toISOString();
        if (status === "passed") {
          const reason = "Verified task duration: " + result;
          db.prepare(
            "UPDATE tasks SET state='completed',reason=?,revision=revision+1,updated_at=? WHERE id=?",
          ).run(reason, now, ticket.task.id);
          const saved = taskRow(db, ticket.task.id);
          if (
            saved?.state !== "completed" ||
            saved.revision !== input.taskRevision + 1 ||
            saved.output !== ticket.task.output ||
            saved.reason !== reason
          )
            throw new SyncError(503, "Task result read-back failed.");
          event(
            db,
            ticket.task.id,
            "task.duration-completed",
            "Checked and saved the isolated duration result.",
          );
        }
        db.prepare(
          "UPDATE utility_runs SET state=?,updated_at=? WHERE id=?",
        ).run(status, now, ticket.id);
        return status;
      }),
    );
  } catch (error) {
    withStore((db) =>
      db
        .prepare(
          "UPDATE utility_runs SET state='error',updated_at=? WHERE id=? AND state='running'",
        )
        .run(new Date().toISOString(), ticket.id),
    );
    throw error;
  }
  if (state !== "passed")
    throw new SyncError(
      409,
      state === "stale"
        ? "The task, policy or archive changed during the run. The result was discarded."
        : "Nexus did not save a verified result for this duration task.",
    );
}

export function rollBackTaskDuration(input: {
  taskId: string;
  taskRevision: number;
  runId: string;
  confirmRollback: true;
}) {
  if (
    input.confirmRollback !== true ||
    typeof input.taskId !== "string" ||
    typeof input.runId !== "string" ||
    !Number.isSafeInteger(input.taskRevision)
  )
    throw new SyncError(
      400,
      "Confirm the current duration result to roll back.",
    );
  withStore((db) =>
    transaction(db, () => {
      const row = db
        .prepare(
          `SELECT r.id FROM utility_runs r JOIN candidate_packages p ON p.id=r.package_id
        JOIN tasks t ON t.id=p.task_id WHERE r.id=? AND r.profile_id=?
        AND r.state='passed' AND t.id=? AND t.state='completed' AND t.revision=?
        AND json_extract(r.report,'$.taskRevision')=t.revision-1`,
        )
        .get(input.runId, duration.id, input.taskId, input.taskRevision);
      if (!row) throw new SyncError(409, "The saved duration result changed.");
      const now = new Date().toISOString();
      db.prepare(
        "UPDATE tasks SET state='waiting',reason=?,revision=revision+1,updated_at=? WHERE id=?",
      ).run(
        "Duration result rolled back. Review the archived candidate before another run.",
        now,
        input.taskId,
      );
      db.prepare(
        "UPDATE utility_runs SET state='rolled-back',updated_at=? WHERE id=?",
      ).run(now, input.runId);
      event(
        db,
        input.taskId,
        "task.duration-rolled-back",
        "Returned the task to waiting and retained the candidate.",
      );
    }),
  );
}

export function replaceFailedDurationSource(
  input: PackageSelection & {
    failedRunId: string;
    source: string;
    confirmReplacement: true;
  },
) {
  if (
    input.confirmReplacement !== true ||
    typeof input.taskId !== "string" ||
    typeof input.packageId !== "string" ||
    typeof input.failedRunId !== "string" ||
    typeof input.source !== "string" ||
    !Number.isSafeInteger(input.taskRevision) ||
    !Number.isSafeInteger(input.packageRevision)
  )
    throw new SyncError(
      400,
      "Confirm the replacement source for the failed duration run.",
    );

  withStore((db) =>
    transaction(db, () => {
      const action = "task.duration-source-replaced";
      const detail =
        "Replaced the formatter after isolated run " +
        input.failedRunId +
        ". Earlier archive and checks retained.";
      const prior = db
        .prepare("SELECT detail FROM events WHERE task_id=? AND type=?")
        .get(input.taskId, action);
      if (prior) {
        const task = taskRow(db, input.taskId);
        if (
          prior.detail === detail &&
          task?.state === "waiting" &&
          task.revision === input.taskRevision + 1 &&
          savedCandidate(task.output, task.id).candidate.files.some(
            (file) =>
              file.path === duration.sourcePath &&
              file.content === input.source,
          )
        )
          return;
        throw new SyncError(
          409,
          "This task has used its one formatter replacement.",
        );
      }

      const { task, candidate, manifestHash } = requireWaitingTask(db, input);
      const failure = db
        .prepare(
          `SELECT id FROM utility_runs WHERE package_id=? AND profile_id=?
        AND state='error' AND json_extract(report,'$.taskRevision')=?
        AND json_extract(report,'$.manifestHash')=?
        ORDER BY rowid DESC LIMIT 1`,
        )
        .get(input.packageId, duration.id, task.revision, manifestHash);
      if (
        failure?.id !== input.failedRunId ||
        db
          .prepare(
            "SELECT id FROM utility_runs WHERE package_id=? AND state='running'",
          )
          .get(input.packageId)
      )
        throw new SyncError(
          409,
          "The failed run changed or another run is still active.",
        );

      const previous = candidate.files.find(
        (file) => file.path === duration.sourcePath,
      );
      if (!previous || previous.content.trim() === input.source.trim())
        throw new SyncError(400, "Change the formatter source before saving.");
      let replacement;
      try {
        replacement = validateCandidate({
          ...candidate,
          files: candidate.files.map((file) =>
            file.path === duration.sourcePath
              ? { ...file, content: input.source }
              : file,
          ),
        });
      } catch (error) {
        throw new SyncError(400, (error as Error).message);
      }

      const hash = createHash("sha256")
        .update(JSON.stringify(replacement))
        .digest("hex");
      const output = JSON.stringify({
        schemaVersion: 1,
        parentTaskId: task.id,
        sha256: hash,
        candidate: replacement,
        validation: {
          tests: "not-run",
          promotion: "not-approved",
        },
      });
      db.prepare(
        "UPDATE tasks SET revision=revision+1,reason=?,output=?,updated_at=? WHERE id=?",
      ).run(
        "Replacement saved. Validate and test it before use.",
        output,
        new Date().toISOString(),
        task.id,
      );
      event(db, task.id, action, detail);
    }),
  );
}
