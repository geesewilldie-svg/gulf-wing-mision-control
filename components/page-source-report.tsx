import type { PageSourceReport as Report } from "@/lib/page-source-report";
export default function PageSourceReport({
  report,
  onSelect,
  disabled,
}: {
  report: Report;
  onSelect?: (url: string) => void;
  disabled?: boolean;
}) {
  return (
    <section aria-label="Page source report">
      <h4>Page source report</h4>
      <p>
        Source declarations only. This does not show rendered content or verify
        the page’s claims.
      </p>
      {report.kind === "plain-text" ? (
        <p>Plain text response; no HTML inventory was performed.</p>
      ) : (
        <>
          <p style={{ overflowWrap: "anywhere" }}>
            Title: {report.title || "Not declared"}
          </p>
          <p style={{ overflowWrap: "anywhere" }}>
            Description: {report.description || "Not declared"}
          </p>
          <p>
            {report.links} links · {report.scripts} scripts · {report.images}{" "}
            images · {report.forms} forms
          </p>
          <p>
            Source elements counted; no linked resource was loaded. Template
            contents are excluded.{" "}
            {report.truncated
              ? "The node scan limit was reached; counts are partial."
              : "The bounded source was scanned."}
          </p>
          {(report.linkTargets?.length || 0) > 0 && (
            <>
              <h4>Links available for target review (up to 20)</h4>
              <p>
                These addresses have not been contacted or verified. Relative
                links use the inspected address; relative links on pages
                declaring a base address or with partial scans are omitted.
                Selecting an address only fills the target field.
              </p>
              <ul>
                {report.linkTargets!.map((link) => (
                  <li
                    key={link.url}
                    style={{
                      overflowWrap: "anywhere",
                      marginBottom: "var(--nexus-space-4, 16px)",
                    }}
                  >
                    <p>
                      {link.label} ·{" "}
                      {link.relation === "same-origin"
                        ? "Same origin"
                        : "Other origin"}
                    </p>
                    <p>{link.url}</p>
                    {onSelect && (
                      <div className="nexus-actions">
                        <button
                          disabled={disabled}
                          onClick={() => onSelect(link.url)}
                        >
                          Select linked target
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          {report.headings.length > 0 && (
            <>
              <h4>First source headings (up to 30)</h4>
              <ul>
                {report.headings.map((heading, index) => (
                  <li key={index} style={{ overflowWrap: "anywhere" }}>
                    H{heading.level}: {heading.text}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
