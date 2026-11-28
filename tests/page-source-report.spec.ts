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
