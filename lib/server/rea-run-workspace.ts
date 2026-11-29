import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ChildProcess } from "node:child_process";
import { SyncError } from "./sync-store";
/** Directory/environment isolation for the pinned process; not an OS sandbox. */
export async function withReaRunWorkspace<T>(
  run: (
    workspace: { cwd: string; env: NodeJS.ProcessEnv },
    track: (child: ChildProcess) => void,
  ) => Promise<T>,
) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-rea-run-"));
  let child: ChildProcess | undefined;
  try {
    for (const name of [
      "work",
      "home",
      "tmp",
      "config",
      "cache",
      "data",
      "appdata",
      "localappdata",
    ])
      await fs.mkdir(path.join(root, name), { mode: 0o700 });
    const env: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      ...Object.fromEntries(
        Object.entries(process.env).filter(([name]) =>
          ["PATH", "SystemRoot", "WINDIR", "LANG", "LC_ALL"].includes(name),
        ),
      ),
      HOME: path.join(root, "home"),
      USERPROFILE: path.join(root, "home"),
      TMPDIR: path.join(root, "tmp"),
      TMP: path.join(root, "tmp"),
      TEMP: path.join(root, "tmp"),
      XDG_CONFIG_HOME: path.join(root, "config"),
      XDG_CACHE_HOME: path.join(root, "cache"),
      XDG_DATA_HOME: path.join(root, "data"),
      APPDATA: path.join(root, "appdata"),
      LOCALAPPDATA: path.join(root, "localappdata"),
      REA_MCP_TOOL_FAMILIES: "browser",
    };
    return await run({ cwd: path.join(root, "work"), env }, (process) => {
      if (child) throw Error("Only one owned REA process is permitted");
      child = process;
    });
  } finally {
    if (
      child &&
      child.exitCode === null &&
      child.signalCode === null &&
      child.pid !== undefined
    )
      throw new SyncError(
        503,
        "REA process closure is unconfirmed; its temporary workspace was retained. No successful operation was recorded.",
      );
    try {
      await fs.rm(root, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 100,
      });
    } catch {
      throw new SyncError(
        503,
        "REA temporary workspace cleanup could not be confirmed; no successful operation was recorded.",
      );
    }
  }
}
