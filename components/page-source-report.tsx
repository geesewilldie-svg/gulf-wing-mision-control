import type { PageSourceReport as Report } from "@/lib/page-source-report";
export default function PageSourceReport({ report }: { report: Report }) {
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
