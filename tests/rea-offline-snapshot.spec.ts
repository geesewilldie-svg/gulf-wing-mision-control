import { withReaRunWorkspace } from "../lib/server/rea-run-workspace";
import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import path from "node:path";
import { withOwnedReaBrowser } from "../lib/server/owned-rea-browser";
import { ownedBrowserFixtureOptions } from "./helpers/owned-browser-fixture";
import { reaCatalogExchange } from "../lib/server/rea-protocol";
const source =
  '<h2>Offline example</h2><p>Captured content</p><script>fetch("https://bad.invalid")</script><img src="https://bad.invalid"><form>private controls<input></form>';
test("owned snapshot enforces strict CSP, sanitizes content and cleans its listener", async () => {
  let origin = "";
  await withOwnedReaBrowser(
    new AbortController().signal,
    async (fixture) => {
      origin = fixture.origin;
      expect(fixture.title).toContain("offline snapshot");
      expect(fixture.snapshot?.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
      const response = await fetch(fixture.url),
        html = await response.text();
      expect(response.headers.get("content-security-policy")).toBe(
        "default-src 'none'",
      );
      expect(html).toContain("<h2>Offline example</h2>");
      expect(html).not.toContain("bad.invalid");
      expect(html).not.toContain("private controls");
    },
    {
      sourceSnapshot: { source, mediaType: "text/html" },
      ...ownedBrowserFixtureOptions(),
    },
  );
  await expect(fetch(origin)).rejects.toThrow();
  await expect(
    withOwnedReaBrowser(new AbortController().signal, async () => true, {
      sourceSnapshot: { source, mediaType: "text/html" },
      testWithoutFixtureCsp: true,
    }),
  ).rejects.toThrow("strict fixture CSP");
});
test("real pinned REA inspects sanitized source only in a disposable offline target", async () => {
  const node = process.env.NEXUS_REA_TEST_NODE,
    pkg = process.env.NEXUS_REA_TEST_PACKAGE;
  test.skip(
    !node || !pkg,
    "Explicit isolated compatible REA fixtures required.",
  );
  const result = await withOwnedReaBrowser(
    new AbortController().signal,
    async (fixture, signal) =>
      withReaRunWorkspace(async (workspace, track) => {
        const child = spawn(
          node!,
          [path.join(pkg!, "scripts", "rea.mjs"), "mcp"],
          { cwd: workspace.cwd, env: workspace.env, stdio: "pipe" },
        );
        track(child);
        const result = await reaCatalogExchange(child, signal, fixture);
        expect(child.exitCode).toBe(0);
        return { ...result, snapshot: fixture.snapshot };
      }),
    {
      sourceSnapshot: { source, mediaType: "text/html" },
      ...ownedBrowserFixtureOptions(),
    },
  );
  expect(result.inspection?.evidenceSha256).toMatch(/^[a-f0-9]{64}$/);
  expect(result.snapshot?.truncated).toBe(false);
});
