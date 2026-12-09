/** Shared contract for NEXUS AI -> REA reconstruction orchestration.
 * This module defines data only: it does not fetch websites, execute code, or deploy.
 */
export const REA_RECONSTRUCTION_STAGES = [
  'queued', 'observing', 'specifying', 'generating', 'testing', 'awaiting_review',
  'completed', 'failed', 'cancelled',
] as const;

export type ReaReconstructionStage = (typeof REA_RECONSTRUCTION_STAGES)[number];
export type ReaEvidence = {
  sourceUrl: string;
  observedAt: string;
  kind: 'dom' | 'screenshot' | 'network-metadata' | 'interaction' | 'owner-supplied';
  artifactId: string;
  sha256?: string;
};
export type ReaReconstructionRequest = {
  jobId: string;
  targetUrl: string;
  workspaceId: string;
  requestedBy: string;
  scope: 'public' | 'authorized-session';
  maxPages: number;
  maxDurationMs: number;
  authorizationRef?: string;
};
export type ReaReconstructionJob = {
  request: ReaReconstructionRequest;
  stage: ReaReconstructionStage;
  evidence: ReaEvidence[];
  observedFeatures: string[];
  inferredFeatures: string[];
  generatedArtifactIds: string[];
  testReportArtifactId?: string;
  error?: string;
};

const transitions: Record<ReaReconstructionStage, readonly ReaReconstructionStage[]> = {
  queued: ['observing', 'cancelled', 'failed'],
  observing: ['specifying', 'cancelled', 'failed'],
  specifying: ['generating', 'cancelled', 'failed'],
  generating: ['testing', 'cancelled', 'failed'],
  testing: ['awaiting_review', 'cancelled', 'failed'],
  awaiting_review: ['completed', 'cancelled', 'failed'],
  completed: [], failed: [], cancelled: [],
};

export function canAdvanceReaJob(from: ReaReconstructionStage, to: ReaReconstructionStage): boolean {
  return transitions[from].includes(to);
}

export function validateReaReconstructionRequest(input: ReaReconstructionRequest): string[] {
  const errors: string[] = [];
  let url: URL;
  try { url = new URL(input.targetUrl); }
  catch { return ['targetUrl must be a valid absolute URL']; }
  if (!['https:', 'http:'].includes(url.protocol)) errors.push('Only HTTP(S) targets are supported');
  if (url.username || url.password) errors.push('Credentials must not appear in targetUrl');
  if (!input.jobId.trim() || !input.workspaceId.trim() || !input.requestedBy.trim()) errors.push('Job, workspace and requester are required');
  if (!Number.isSafeInteger(input.maxPages) || input.maxPages < 1 || input.maxPages > 500) errors.push('maxPages must be 1..500');
  if (!Number.isSafeInteger(input.maxDurationMs) || input.maxDurationMs < 1000 || input.maxDurationMs > 3_600_000) errors.push('maxDurationMs must be 1000..3600000');
  if (input.scope === 'authorized-session' && !input.authorizationRef?.trim()) errors.push('Authorized sessions require authorizationRef');
  if (!['public', 'authorized-session'].includes(input.scope)) errors.push('Invalid scope');
  return errors;
}
