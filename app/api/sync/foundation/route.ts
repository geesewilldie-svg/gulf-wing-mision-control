import {
  resumeTaskDuration,
  rollBackTaskDuration,
} from "@/lib/server/foundation/task-duration-resume";
import { recoverReviewedNote } from "@/lib/server/reviewed-note-recovery";
import { inspectNoteVersions } from "@/lib/server/note-versions";
import {
  previewUtilityActivation,
  activateUtility,
  changeUtilityBinding,
  runUsdUtility,
} from "@/lib/server/foundation/utility-activation";
import {
  verifyReviewedCandidate,
  previewCandidatePackage,
  stageCandidatePackage,
  revokeCandidatePackage,
} from "@/lib/server/foundation/candidate-promotion";
import { runReviewedCandidateTests } from "@/lib/server/foundation/candidate-tests";
import { memoryVault } from "@/lib/server/memory-vault";
import { portableMemory } from "@/lib/server/portable-memory";
import {
  authorized,
  sameOrigin,
  readBody,
  response,
  failure,
  SyncError,
} from "@/lib/server/sync-store";
import {
  acknowledgeWorker,
  deleteTask,
  backupFoundation,
  snapshot,
  createTask,
  changeTask,
  saveMemory,
  deleteMemory,
  setPolicy,
  memoryContext,
  listConversationMemory,
} from "@/lib/server/foundation/store";
import {
  foundationCapabilities,
  scope,
  text,
} from "@/lib/foundation/contracts";
import {
  validateTaskCandidate,
  decideCandidate,
} from "@/lib/server/foundation/candidate-review";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    await authorized(request, true);
    return response({ ...snapshot(), capabilities: foundationCapabilities });
  } catch (e) {
    return failure(e);
  }
}
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    await authorized(request, true);
    const body = (await readBody(request, 16000)) as any;
    if (!body || typeof body !== "object")
      throw new SyncError(400, "Choose a supported foundation operation.");
    try {
      switch (body.op) {
        case "memory.vault.recover":
          return response(await recoverReviewedNote(body));
        case "memory.notes.inspect":
          return response(await inspectNoteVersions(body));
        case "memory.journal.disable":
        case "memory.vault.status":
        case "memory.vault.disable":
        case "memory.vault.preview":
        case "memory.vault.save":
          return response(await memoryVault(body));
        case "memory.export": {
          const workspace = scope(body.scope);
          return response({
            markdown: portableMemory(
              listConversationMemory(workspace),
              workspace,
              new Date().toISOString(),
            ),
            filename: `nexus-memory-${workspace.toLowerCase().replace(/ /g, "-")}.md`,
          });
        }
        case "utility.preview":
          return response(previewUtilityActivation(body));
        case "utility.activate":
          activateUtility(body);
          break;
        case "utility.change":
          changeUtilityBinding(body);
          break;
        case "utility.run":
          return response(await runUsdUtility(body, request.signal));
        case "candidate.verify":
          await verifyReviewedCandidate(body, request.signal);
          break;
        case "candidate.package.preview":
          return response(previewCandidatePackage(body));
        case "candidate.package.stage":
          stageCandidatePackage(body);
          break;
        case "candidate.package.revoke":
          revokeCandidatePackage(body);
          break;
        case "candidate.test":
          await runReviewedCandidateTests(body, request.signal);
          break;
        case "candidate.validate":
          await validateTaskCandidate(body, request.signal);
          break;
        case "candidate.decide":
          decideCandidate(body);
          break;
        case "worker.acknowledge":
          acknowledgeWorker(body);
          break;
        case "task.duration.resume":
          await resumeTaskDuration(body, request.signal);
          break;
        case "task.duration.rollback":
          rollBackTaskDuration(body);
          break;
        case "task.create":
          createTask(body);
          break;
        case "task.delete":
          deleteTask(body);
          break;
        case "backup.create":
          return response({ filename: backupFoundation() });
        case "task.change":
          changeTask(body);
          break;
        case "memory.save":
          saveMemory(body);
          break;
        case "memory.delete":
          deleteMemory(body);
          break;
        case "policy.set":
          setPolicy(body);
          break;
        case "memory.search":
          return response({
            context: JSON.parse(
              memoryContext(scope(body.scope), text(body.query, 2000)),
            ),
          });
        default:
          throw new SyncError(400, "Unsupported foundation operation.");
      }
    } catch (e) {
      if (e instanceof SyncError) throw e;
      if (
        e instanceof Error &&
        /Enter text|Choose a supported workspace/.test(e.message)
      )
        throw new SyncError(400, e.message);
      throw e;
    }
    return response({ ...snapshot(), capabilities: foundationCapabilities });
  } catch (e) {
    return failure(e);
  }
}
