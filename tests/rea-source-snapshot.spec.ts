import { test, expect } from "@playwright/test";
import { reaSourceSnapshot } from "../lib/server/rea-source-snapshot";
test("snapshot preserves basic text structure and removes executable/network-bearing structures", () => {
  const result = reaSourceSnapshot(
    '<h1 onclick="alert(1)">Title</h1><p style="background:url(https://bad.invalid)">Hello &amp; <a href="https://bad.invalid">link label</a><img src=x></p><script>secret()</script><form>private form<input value=secret></form><iframe srcdoc="bad"></iframe><svg><text>svg</text></svg><template>template</template>',
    "text/html",
  );
  expect(result.html).toBe("<h1>Title</h1><p>Hello &amp; link label</p>");
  expect(result.truncated).toBe(false);
  expect(
    reaSourceSnapshot("<script>literal & text</script>", "text/plain").html,
  ).toBe("<pre>&lt;script&gt;literal &amp; text&lt;/script&gt;</pre>");
});
test("snapshot enforces input/output/depth limits and closes retained structure", () => {
  expect(() => reaSourceSnapshot("x".repeat(262145), "text/html")).toThrow();
  const large = reaSourceSnapshot(
    "<p>" + "&".repeat(100000) + "</p>",
    "text/html",
  );
  expect(large.truncated).toBe(true);
  expect(Buffer.byteLength(large.html)).toBeLessThanOrEqual(131072);
  expect(large.html.endsWith("</p>")).toBe(true);
  expect(large.bytes).toBe(Buffer.byteLength(large.html));
  const dense = reaSourceSnapshot("<x></x>".repeat(21000), "text/html");
  expect(dense.truncated).toBe(true);
  expect(dense.visitedNodes).toBe(20000);
  const deep = reaSourceSnapshot(
    "<div>".repeat(100) + "text" + "</div>".repeat(100),
    "text/html",
  );
  expect(deep.truncated).toBe(true);
  expect(deep.html.match(/<div>/g)?.length).toBe(
    deep.html.match(/<\/div>/g)?.length,
  );
});
test("actual browser snapshot creates no requests, scripts, forms, frames or URL attributes", async ({
  page,
}) => {
  let requests = 0;
  await page.route("**/*", (route) => {
    requests++;
    return route.abort();
  });
  const result = reaSourceSnapshot(
    '<meta http-equiv=refresh content="0;url=https://bad.invalid"><base href="https://bad.invalid"><h2>Accessible title</h2><p>Body</p><img src=https://bad.invalid><script>window.__ran=true</script><iframe src=https://bad.invalid></iframe><a href=javascript:alert(1)>label</a><form action=https://bad.invalid>form</form>',
    "text/html",
  );
  await page.setContent(result.html);
  await expect(
    page.getByRole("heading", { name: "Accessible title" }),
  ).toBeVisible();
  expect(
    await page.locator("script,iframe,img,form,input,a,meta,base,svg").count(),
  ).toBe(0);
  expect(
    await page.evaluate(() => Reflect.get(window, "__ran")),
  ).toBeUndefined();
  expect(requests).toBe(0);
});
