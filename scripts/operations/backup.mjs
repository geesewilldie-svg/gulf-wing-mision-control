import { Operations } from "../../lib/operations/store.mjs";
import { mkdirSync, copyFileSync, existsSync, chmodSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
const store = new Operations();
try {
  const folder = path.join(
    store.root,
    "backups",
    new Date().toISOString().replace(/[:.]/g, "-") + "-" + randomUUID(),
  );
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = path.join(folder, "operations.sqlite");
  store.db.prepare("VACUUM INTO ?").run(file);
  if (process.platform !== "win32") chmodSync(file, 0o600);
  if (process.argv.includes("--include-vault")) {
    const key = path.join(store.root, "operations-vault.key");
    if (existsSync(key)) {
      copyFileSync(key, path.join(folder, "operations-vault.key"));
      if (process.platform !== "win32")
        chmodSync(path.join(folder, "operations-vault.key"), 0o600);
    }
  }
  console.log("Private local SQLite backup saved:", folder);
  console.log(
    "Keep backups private. Stop workers and revoke browser sessions before controlled restore.",
  );
} finally {
  store.close();
}
