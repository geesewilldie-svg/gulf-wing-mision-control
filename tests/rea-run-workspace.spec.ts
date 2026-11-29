import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { withReaRunWorkspace } from "../lib/server/rea-run-workspace";
test("one owned process uses temporary work/home/cache paths without inherited secrets and cleanup removes files", async () => {
  let root = "";
  const secret = process.env.REA_TEST_PRIVATE_TOKEN;
  process.env.REA_TEST_PRIVATE_TOKEN = "PRIVATE";
  try {
    const result = await withReaRunWorkspace(async (workspace, track) => {
      root = path.dirname(workspace.cwd);
      expect(workspace.env.REA_TEST_PRIVATE_TOKEN).toBeUndefined();
      expect(workspace.env.HOME).not.toBe(process.env.HOME);
      expect(workspace.env.REA_MCP_TOOL_FAMILIES).toBe("browser");
      const child = spawn(
        process.execPath,
        [
          "-e",
          'const fs=require("node:fs");fs.writeFileSync("artifact.txt","synthetic");fs.writeFileSync(process.env.HOME+"/home.txt","synthetic");',
        ],
        { cwd: workspace.cwd, env: workspace.env, stdio: "pipe" },
      );
      track(child);
      await new Promise<void>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", (code) =>
          code === 0 ? resolve() : reject(Error("failed")),
        );
      });
      expect(
        await fs.readFile(path.join(workspace.cwd, "artifact.txt"), "utf8"),
      ).toBe("synthetic");
      return "complete";
    });
    expect(result).toBe("complete");
    await expect(fs.lstat(root)).rejects.toThrow();
  } finally {
    if (secret === undefined) delete process.env.REA_TEST_PRIVATE_TOKEN;
    else process.env.REA_TEST_PRIVATE_TOKEN = secret;
  }
});
test("callback failure cleans closed-process workspace and preserves the original failure", async () => {
  let root = "";
  await expect(
    withReaRunWorkspace(async (workspace) => {
      root = path.dirname(workspace.cwd);
      throw Error("synthetic failure");
    }),
  ).rejects.toThrow("synthetic failure");
  await expect(fs.lstat(root)).rejects.toThrow();
});
test("an unclosed owned process withholds success and retains its workspace", async () => {
  let root = "";
  let child: ReturnType<typeof spawn> | undefined;
  try {
    await expect(
      withReaRunWorkspace(async (workspace, track) => {
        root = path.dirname(workspace.cwd);
        child = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
          cwd: workspace.cwd,
          env: workspace.env,
          stdio: "pipe",
        });
        track(child);
        return true;
      }),
    ).rejects.toThrow("closure is unconfirmed");
    expect((await fs.lstat(root)).isDirectory()).toBe(true);
  } finally {
    if (child) {
      const closed = new Promise<void>((resolve) =>
        child!.once("close", () => resolve()),
      );
      child.kill();
      await closed;
    }
    if (root) await fs.rm(root, { recursive: true, force: true });
  }
});
