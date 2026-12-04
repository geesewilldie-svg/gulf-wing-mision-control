"use client";
import { useState } from "react";
import type { FoundationSnapshot, NexusTask } from "@/lib/foundation/contracts";
import {
  selectVerificationProfile,
  verificationProfiles,
} from "@/lib/foundation/verification-profiles.mjs";
type Review = NonNullable<FoundationSnapshot["candidateReviews"]>[number];
export default function CandidateVerification({
  task,
  review,
  sourcePaths,
  supplied,
  verifications,
  disabled,
  mutate,
}: {
  task: NexusTask;
  review: Review;
  sourcePaths: string[];
  supplied: NonNullable<FoundationSnapshot["candidateTestRuns"]>;
  verifications: NonNullable<FoundationSnapshot["candidateVerifications"]>;
  disabled: boolean;
  mutate: (body: unknown) => Promise<any>;
}) {
  const [consent, setConsent] = useState("");
  const [preview, setPreview] = useState<{
    identity: string;
    manifest: unknown;
    manifestHash: string;
  } | null>(null);
  const [stageConsent, setStageConsent] = useState("");
  const latestSupplied = supplied.find(
    (r) =>
      r.taskId === task.id &&
      r.taskRevision === task.revision &&
      r.reviewId === review.id &&
      r.candidateHash === review.candidateHash,
  );
  const profile = selectVerificationProfile(sourcePaths);
  const latest = verifications.find((v) => v.taskId === task.id);
  const identity = `${review.id}:${review.revision}:${task.revision}:${review.candidateHash}:${latestSupplied?.id}:${latest?.id}:${profile?.contract.id}:${profile?.contract.version}`;
  const payload = {
    reviewId: review.id,
    reviewRevision: review.revision,
    taskRevision: task.revision,
    candidateHash: review.candidateHash,
    profileId: profile?.contract.id,
    profileVersion: profile?.contract.version,
  };
  const allowed =
    review.state === "accepted-for-tests" && latestSupplied?.state === "passed";
  const current =
    latest?.state === "passed" &&
    latest.profileId === profile?.contract.id &&
    latest.profileVersion === profile?.contract.version &&
    latest.reviewId === review.id &&
    latest.candidateHash === review.candidateHash &&
    latest.taskRevision === task.revision &&
    latest.reviewRevision === review.revision &&
    latest.testRunId === latestSupplied?.id;
  return (
    <section aria-label="Independent verification">
      <h4>Independent verification and inactive package</h4>
      {!profile ? (
        <p>
          Independent verification requires exactly one supported source file.
          Supported files are{" "}
          {verificationProfiles
            .map(({ contract }) => contract.sourcePath)
            .join(" or ")}.
        </p>
      ) : (
        <>
          <p>
            {profile.label} v{profile.contract.version}: {profile.contract.cases.length}{" "}
            fixed checks with results evaluated outside the candidate.
          </p>
          <label className="business-check">
            <input
              type="checkbox"
              checked={consent === identity}
              disabled={!allowed || disabled}
              onChange={(e) => setConsent(e.target.checked ? identity : "")}
            />
            I approve one independent {profile.consentName} contract check of
            this exact candidate.
          </label>
          <div className="nexus-actions">
            <button
              disabled={
                disabled ||
                !allowed ||
                consent !== identity ||
                verifications.some((v) => v.state === "running") ||
                supplied.some((r) => r.state === "running")
              }
              onClick={() => {
                setConsent("");
                setPreview(null);
                void mutate({
                  op: "candidate.verify",
                  ...payload,
                  confirmIndependent: true,
                });
              }}
            >
              Run independent verification
            </button>
          </div>
        </>
      )}
      {latest && (
        <>
          <p role="status">
            Independent verification: {latest.state} ·{" "}
            {latest.report.passed || 0} passed · {latest.report.failed || 0}{" "}
            failed
          </p>
          {latest.report.error && <p>{latest.report.error}</p>}
          {!!latest.report.tests?.length && (
            <details>
              <summary>Verification case results</summary>
              {latest.report.tests.map((t, i) => (
                <p key={i}>
                  {t.name}: {t.status}
                  {t.detail ? " — " + t.detail : ""}
                </p>
              ))}
            </details>
          )}
          <div className="nexus-actions">
            <button
              disabled={disabled || !current}
              onClick={async () => {
                setStageConsent("");
                const r = await mutate({
                  op: "candidate.package.preview",
                  ...payload,
                  verificationId: latest.id,
                });
                if (r?.manifestHash) setPreview({ ...r, identity });
              }}
            >
              Preview inactive package
            </button>
          </div>
        </>
      )}
      {preview?.identity === identity && (
        <>
          <p>
            Review this exact package. Staging stores an immutable private
            package in Nexus. It does not edit project files, activate a skill,
            merge, deploy or change estimates.
          </p>
          <pre>{JSON.stringify(preview.manifest, null, 2)}</pre>
          <p style={{ overflowWrap: "anywhere" }}>
            Package SHA-256: {preview.manifestHash}
          </p>
          <label className="business-check">
            <input
              type="checkbox"
              checked={stageConsent === preview.manifestHash}
              onChange={(e) =>
                setStageConsent(e.target.checked ? preview.manifestHash : "")
              }
            />
            I approve storing this exact package as inactive.
          </label>
          <div className="nexus-actions">
            <button
              disabled={
                disabled || !current || stageConsent !== preview.manifestHash
              }
              onClick={async () => {
                setStageConsent("");
                const r = await mutate({
                  op: "candidate.package.stage",
                  ...payload,
                  verificationId: latest!.id,
                  previewHash: preview.manifestHash,
                  confirmStage: true,
                });
                if (r) setPreview(null);
              }}
            >
              Stage inactive package
            </button>
          </div>
        </>
      )}
    </section>
  );
}
