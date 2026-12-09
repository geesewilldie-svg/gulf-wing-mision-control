import type { inspectReaOfflineSource } from '@/lib/server/rea-offline-inspection';
import { authorized, sameOrigin, readBody, response, failure, SyncError } from '@/lib/server/sync-store';
import { validateReaReconstructionRequest, type ReaReconstructionRequest, type ReaReconstructionJob } from '@/lib/nexus-ai/rea-reconstruction-contract';

/** First operational bridge: inspect a single publicly accessible source, return
 * evidence, and stop at specification review. No generated code is executed or deployed.
 * The underlying inspector enforces URL/SSRF checks, an owned browser, and a 60s cap.
 */
export async function handleReaReconstruction(
  request: Request,
  inspectSource: typeof inspectReaOfflineSource,
) {
  let deadline: AbortSignal | undefined;
  try {
    sameOrigin(request);
    await authorized(request, true);
    const body = (await readBody(request, 4000)) as Partial<ReaReconstructionRequest> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new SyncError(400, 'A reconstruction request is required.');
    const fields = ['jobId', 'targetUrl', 'workspaceId', 'requestedBy', 'scope', 'maxPages', 'maxDurationMs', 'authorizationRef'];
    if (Object.keys(body).some(key => !fields.includes(key))) throw new SyncError(400, 'Unknown reconstruction request field.');
    if (typeof body.jobId !== 'string' || typeof body.targetUrl !== 'string' || typeof body.workspaceId !== 'string' || typeof body.requestedBy !== 'string' || typeof body.scope !== 'string' || typeof body.maxPages !== 'number' || typeof body.maxDurationMs !== 'number' || (body.authorizationRef !== undefined && typeof body.authorizationRef !== 'string')) throw new SyncError(400, 'Invalid reconstruction request fields.');
    const input = body as ReaReconstructionRequest;
    const errors = validateReaReconstructionRequest(input);
    if (errors.length) throw new SyncError(400, errors.join('; '));
    if (input.scope !== 'public') throw new SyncError(403, 'Authorized-session reconstruction is not enabled on this endpoint.');
    if (input.maxPages !== 1) throw new SyncError(400, 'This bounded inspection endpoint currently supports one page per job.');
    deadline = AbortSignal.timeout(Math.min(input.maxDurationMs, 60_000));
    const signal = AbortSignal.any([request.signal, deadline]);
    signal.throwIfAborted();
    const result = await inspectSource(input.targetUrl, signal);
    signal.throwIfAborted();
    const job: ReaReconstructionJob = {
      request: input,
      stage: 'specifying',
      evidence: [{
        sourceUrl: result.snapshot.url,
        observedAt: result.snapshot.completedAt,
        kind: 'dom',
        artifactId: result.snapshot.evidenceId,
        sha256: result.snapshot.evidenceSha256,
      }],
      observedFeatures: [],
      inferredFeatures: [],
      generatedArtifactIds: [],
    };
    return response({ job, inspection: result, notice: 'Offline evidence captured. Specification, code generation, backend/database inference and deployment have not been performed.' });
  } catch (error) {
    // Preserve substantive failures, especially unconfirmed browser cleanup.
    if (deadline?.aborted && error === deadline.reason && !request.signal.aborted)
      return failure(new SyncError(504, 'The inspection exceeded its time limit.'));
    return failure(error);
  }
}
