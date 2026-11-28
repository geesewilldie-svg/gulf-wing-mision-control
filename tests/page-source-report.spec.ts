import { test, expect } from "@playwright/test";
import { pageSourceReport } from "../lib/server/page-source-report";
test("HTML parser reports decoded source declarations without fetching or executing", () => {
  const report = pageSourceReport(
    '<title>A &amp; B</title><meta name="DESCRIPTION" content="Our &quot;work&quot;"><h1>Hello <em>world</em></h1><script>fetch("https://bad.invalid/")</script><a href="javascript:alert(1)">Link</a><img src="https://bad.invalid/pixel"><form></form><template><h2>Hidden</h2><img src="x"></template>',
    "text/html",
  );
  expect(report.title).toBe("A & B");
  expect(report.description).toBe('Our "work"');
  expect(report.headings).toEqual([{ level: 1, text: "Hello world" }]);
  expect([report.links, report.scripts, report.images, report.forms]).toEqual([
    1, 1, 1, 1,
  ]);
  expect(report.truncated).toBe(false);
});
test("limits source, declaration lengths, heading count and node traversal", () => {
  const report = pageSourceReport(
    "<title>" +
      "a".repeat(400) +
      '</title><meta name="description" content="' +
      "b".repeat(700) +
      '">' +
      "<h2>heading</h2>".repeat(40),
    "text/html",
  );
  expect(report.title).toHaveLength(300);
  expect(report.description).toHaveLength(600);
  expect(report.headings).toHaveLength(30);
  const dense = pageSourceReport("<i></i>".repeat(21000), "text/html");
  expect(dense.scannedNodes).toBe(20000);
  expect(dense.truncated).toBe(true);
  expect(() => pageSourceReport("a".repeat(262145), "text/html")).toThrow();
  expect(pageSourceReport("<h1>literal</h1>", "text/plain").headings).toEqual(
    [],
  );
  expect(() => pageSourceReport("x", "application/pdf")).toThrow();
});
test("comments, raw script text and malformed markup do not invent source elements", () => {
  const report = pageSourceReport(
    '<!--<img src=x>--><script>"<h1>fake</h1><img src=x>"</script><h2>Actual &lt;img&gt;</h2>',
    "text/html",
  );
  expect(report.images).toBe(0);
  expect(report.headings).toEqual([{ level: 2, text: "Actual <img>" }]);
});

test("link inventory resolves reviewed targets without offering secret/local/executable destinations", () => {
  const report = pageSourceReport(
    '<a href="/next">Next &amp; more</a><a href="/next">Duplicate</a><a href="https://other.org/work">Other</a><a href="javascript:alert(1)">Bad</a><a href="https://localhost/">Local</a><a href="https://example.com/?secret=1">Secret</a><a href="#part">Fragment</a><a href="https://user:pass@example.com/">Credential</a>',
    "text/html",
    "https://example.com/path",
  );
  expect(report.linkTargets).toEqual([
    {
      url: "https://example.com/next",
      label: "Next & more",
      relation: "same-origin",
    },
    { url: "https://other.org/work", label: "Other", relation: "other-origin" },
  ]);
  const base = pageSourceReport(
    '<a href="/ambiguous">Relative</a><a href="https://other.org/work">Absolute</a><base href="https://elsewhere.org/">',
    "text/html",
    "https://example.com/path",
  );
  expect(base.linkTargets?.map((link) => link.url)).toEqual([
    "https://other.org/work",
  ]);
  const many = pageSourceReport(
    Array.from({ length: 40 }, (_, i) => `<a href="/path${i}">${i}</a>`).join(
      "",
    ),
    "text/html",
    "https://example.com/path",
  );
  expect(many.linkTargets).toHaveLength(20);
});
