'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReaReconstructionJob } from '@/lib/nexus-ai/rea-reconstruction-contract';

/** Public-source evidence capture UI. No autonomous code execution or deployment. */
export default function NexusReaReconstruction({ workspaceId = 'Personal' }: { workspaceId?: string }) {
  const [url, setUrl] = useState('');
  const [job, setJob] = useState<ReaReconstructionJob | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => {
    const pending = controller.current;
    controller.current = null;
    pending?.abort();
  }, []);

  function cancelInspection() {
    const pending = controller.current;
    controller.current = null;
    pending?.abort();
    setBusy(false);
  }

  async function inspect(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    setJob(null);
    setError('');
    try {
      const response = await fetch('/api/sync/nexus/rea/reconstruct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        signal: abort.signal,
        body: JSON.stringify({
          jobId: crypto.randomUUID(), targetUrl: url, workspaceId,
          requestedBy: 'authenticated-owner', scope: 'public', maxPages: 1, maxDurationMs: 60000,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Inspection failed');
      if (controller.current === abort && !abort.signal.aborted) setJob(payload.job);
    } catch (e) {
      if (controller.current === abort && !abort.signal.aborted) setError(e instanceof Error ? e.message : 'Inspection failed');
    } finally {
      if (controller.current === abort) { controller.current = null; setBusy(false); }
    }
  }

  return (
    <section aria-label="NEXUS REA source inspection">
      <h3>REA source inspection</h3>
      <p>Inspect one public webpage in an isolated, bounded session. No code generation or deployment.</p>
      <form onSubmit={inspect}>
        <label htmlFor="nexus-rea-target-url">Public website URL</label>
        <input id="nexus-rea-target-url" type="url" required disabled={busy} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://example.com" />
        <div className="nexus-actions">
          <button type="submit" disabled={busy}>{busy ? 'Inspecting…' : 'Inspect source'}</button>
          {busy && <button type="button" onClick={cancelInspection}>Cancel inspection</button>}
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {job && <div role="status">
        <p>Job: {job.request.jobId}</p>
        <p>Stage: {job.stage} — awaiting further implementation and review</p>
        <p>Evidence records: {job.evidence.length}</p>
        <ul>{job.evidence.map((item, i) => <li key={`${item.artifactId}-${i}`}>{item.kind}: {item.sourceUrl} (SHA-256: {item.sha256 || 'unavailable'})</li>)}</ul>
      </div>}
    </section>
  );
}
