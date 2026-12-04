"use client";

import { useState } from "react";
import { candidateSchema } from "@/lib/foundation/candidate";
import duration from "@/lib/foundation/task-duration-contract.json";

export default function DurationFormatterRepair({
  original,
  disabled,
  save,
}: {
  original: string;
  disabled: boolean;
  save: (source: string) => Promise<unknown>;
}) {
  const [source, setSource] = useState(original);
  const [confirmed, setConfirmed] = useState(false);
  const changed = source.trim().length > 0 && source.trim() !== original.trim();

  return (
    <details>
      <summary>Replace failed formatter source</summary>
      <p>
        Edit the formatter or paste replacement TypeScript. You can save one
        replacement for this task. The earlier archive and its checks remain
        available.
      </p>
      <label>
        Formatter source · {duration.sourcePath}
        <textarea
          rows={12}
          maxLength={
            candidateSchema.properties.files.items.properties.content.maxLength
          }
          spellCheck={false}
          value={source}
          onChange={(event) => {
            setSource(event.target.value);
            setConfirmed(false);
          }}
        />
      </label>
      <label className="business-check">
        <input
          type="checkbox"
          disabled={!changed || disabled}
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        I approve saving this replacement for review.
      </label>
      <div className="nexus-actions">
        <button
          disabled={!changed || !confirmed || disabled}
          onClick={() => {
            setConfirmed(false);
            void save(source);
          }}
        >
          Save replacement for review
        </button>
      </div>
    </details>
  );
}
