"use client";

import { useState } from "react";
import { durationTaskMinutes } from "@/lib/foundation/duration-task";
import duration from "@/lib/foundation/task-duration-contract.json";
import type { FoundationSnapshot, NexusTask } from "@/lib/foundation/contracts";

export default function TaskDurationResume({
  task,
  data,
  disabled,
  mutate,
}: {
  task: NexusTask;
  data: FoundationSnapshot;
  disabled: boolean;
  mutate: (body: unknown) => Promise<unknown>;
}) {
  const [approval, setApproval] = useState("");
  const application = data.durationApplications?.find(
    ({ taskId }) => taskId === task.id,
  );
  const rollback = application?.state === "passed";
  const minutes = durationTaskMinutes(task.request);
  const archive = data.candidatePackages?.find(
    (pkg) =>
      pkg.taskId === task.id &&
      pkg.profileId === duration.id &&
      pkg.profileVersion === duration.version &&
      pkg.state === "inactive" &&
      (pkg.taskRevision === task.revision ||
        (application?.state === "rolled-back" &&
          pkg.id === application.packageId)),
  );
  if (
    !rollback &&
    (task.state !== "waiting" ||
      task.mode !== "development" ||
      minutes === null ||
      !archive)
  )
    return null;

  const operation = rollback
    ? {
        op: "task.duration.rollback",
        runId: application.runId,
        confirmRollback: true,
      }
    : {
        op: "task.duration.resume",
        packageId: archive?.id,
        packageRevision: archive?.revision,
        policyRevision: data.policy.revision,
        confirmResume: true,
      };
  const request = {
    taskId: task.id,
    taskRevision: task.revision,
    ...operation,
  };
  const identity = JSON.stringify(request);
  const unavailable = disabled || (!rollback && !data.policy.planningEnabled);
  return (
    <section aria-label="Task duration result">
      <h5>
        {rollback
          ? "Saved duration result"
          : "Resume with the archived formatter"}
      </h5>
      {rollback ? (
        <p>
          Rollback returns this task to waiting and keeps its archived
          formatter.
        </p>
      ) : (
        <>
          <p>
            Run the archived formatter for the {minutes}{" "}
            {minutes === 1 ? "minute" : "minutes"} in this request.
          </p>
          <p style={{ overflowWrap: "anywhere" }}>
            Package SHA-256 {archive?.manifestHash}
          </p>
        </>
      )}
      <label className="business-check">
        <input
          type="checkbox"
          disabled={unavailable}
          checked={approval === identity}
          onChange={(event) =>
            setApproval(event.target.checked ? identity : "")
          }
        />
        {rollback
          ? "I approve rolling back this result."
          : "I approve using this archive for this task."}
      </label>
      <div className="nexus-actions">
        <button
          disabled={unavailable || approval !== identity}
          onClick={() => {
            setApproval("");
            void mutate(request);
          }}
        >
          {rollback ? "Roll back duration result" : "Resume duration task"}
        </button>
      </div>
    </section>
  );
}
