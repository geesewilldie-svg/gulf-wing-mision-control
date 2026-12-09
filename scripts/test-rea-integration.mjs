import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { reaTarget, reaRuntimeCompatible } from "./rea-target.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
try {
  const args = process.argv.slice(2);
  const preflightOnly = args.length === 1 && args[0] === "--preflight";
  if (args.length && !preflightOnly)
    throw Error("Usage: npm run test:rea:integration -- [--preflight]");
  const node = process.env.NEXUS_REA_TEST_NODE;
  const pkg = process.env.NEXUS_REA_TEST_PACKAGE;
  if (!node || !pkg || !path.isAbsolute(node) || !path.isAbsolute(pkg))
    throw Error(
      "Set absolute NEXUS_REA_TEST_NODE and NEXUS_REA_TEST_PACKAGE paths to an explicitly prepared isolated fixture. No install or test was started.",
    );
  const version = spawnSync(node, ["--version"], {
    encoding: "utf8",
    timeout: 5000,
    maxBuffer: 10000,
  });
  if (version.status !== 0 || !reaRuntimeCompatible(version.stdout.trim()))
    throw Error(
      "The explicitly configured test Node runtime is unavailable or incompatible. No REA process was started.",
    );
  function read(relative, limit) {
    const filename = path.join(pkg, relative);
    const stat = fs.lstatSync(filename);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > limit)
      throw Error(
        "The isolated package contains an unsupported protocol file.",
      );
    return fs.readFileSync(filename);
  }
  const metadata = JSON.parse(read("package.json", 64000));
  if (
    metadata.name !== reaTarget.package ||
    metadata.version !== reaTarget.version ||
    metadata.engines?.node !== reaTarget.engines
  )
    throw Error(
      "The isolated package metadata does not match the pinned REA target.",
    );
  const hashes = JSON.parse(
    fs.readFileSync(
      path.join(root, "scripts/rea-runtime/protocol-hashes.json"),
      "utf8",
    ),
  );
  for (const [relative, expected] of Object.entries(hashes)) {
    if (
      relative.startsWith("/") ||
      relative.split(/[\\/]/).includes("..") ||
      !/^[a-f0-9]{64}$/.test(expected) ||
      createHash("sha256").update(read(relative, 10000000)).digest("hex") !==
        expected
    )
      throw Error(
        "Pinned REA protocol source verification failed. No REA process was started.",
      );
  }
  const { chromium } = await import("@playwright/test");
  const browser = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || chromium.executablePath();
  try {
    if (!path.isAbsolute(browser) || !fs.statSync(browser).isFile())
      throw Error("Expected an absolute executable path.");
    fs.accessSync(browser, fs.constants.X_OK);
  } catch {
    throw Error("Test Chromium is unavailable. Install Playwright Chromium in the isolated checkout or configure its absolute executable path. No REA or Chromium process was started.");
  }
  if (preflightOnly) {
    console.log(`Preflight passed: Node ${version.stdout.trim()}, pinned REA ${reaTarget.version}, and a test Chromium executable. No REA or Chromium process was started; acceptance tests have not run.`);
  } else {
    console.log(
      `Verified isolated runtime ${version.stdout.trim()} and pinned REA ${reaTarget.version}. Running catalog, owned-loopback, offline snapshot and controller receipt checks only.`,
    );
    const result = spawnSync(
      process.execPath,
      [
        path.join(root, "node_modules/@playwright/test/cli.js"),
        "test",
        "tests/rea-protocol.spec.ts",
        "tests/rea-owned-browser.spec.ts",
        "tests/rea-offline-snapshot.spec.ts",
        "tests/nexus-rea-handoff.spec.ts",
        "--grep",
        "pinned real REA process|real REA inspects only|real pinned REA inspects sanitized source|real pinned REA returns a saved controller receipt",
        "--reporter=json",
      ],
      {
        cwd: root,
        env: process.env,
        encoding: "utf8",
        timeout: 120000,
        maxBuffer: 5000000,
        stdio: ["ignore", "pipe", "inherit"],
      },
    );
    const reports = path.join(root, "artifacts/rea-integration");
    fs.mkdirSync(reports, { recursive: true });
    const report = path.join(reports, `${randomUUID()}.json`);
    fs.writeFileSync(report, result.stdout || "", { flag: "wx", mode: 0o600 });
    if (result.status !== 0)
      throw Error(`Real REA tests failed or timed out. Report: ${report}`);
    const stats = JSON.parse(result.stdout).stats;
    if (
      stats.expected !== 8 ||
      stats.unexpected !== 0 ||
      stats.skipped !== 0 ||
      stats.flaky !== 0
    )
      throw Error(
        `Expected eight clean real-REA checks with no skips/retries. Report: ${report}`,
      );
    console.log(
      `Eight real pinned-REA checks passed; no skips or flaky results. Report: ${report}`,
    );
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
