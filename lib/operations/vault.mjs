import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
} from "node:fs";
import path from "node:path";
import { id, text, OpsError } from "./csv.mjs";
function privateFile(file) {
  const s = lstatSync(file);
  if (
    s.isSymbolicLink() ||
    !s.isFile() ||
    (process.platform !== "win32" && s.mode & 0o077)
  )
    throw new OpsError(
      503,
      "Credential files require private owner-only permissions.",
    );
}
function key(root) {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const f = path.join(root, "operations-vault.key");
  if (!existsSync(f)) {
    try {
      writeFileSync(f, randomBytes(32), { mode: 0o600, flag: "wx" });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
  privateFile(f);
  const k = readFileSync(f);
  if (k.length !== 32) throw new OpsError(503, "Invalid vault key.");
  return k;
}
export function saveSecret(store, tenant, ref, value) {
  store.tenant(tenant);
  id(ref);
  text(value, 8000);
  const iv = randomBytes(12),
    cipher = createCipheriv("aes-256-gcm", key(store.root), iv);
  cipher.setAAD(Buffer.from(tenant + "\0" + ref));
  const encrypted = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  store.db
    .prepare(
      "INSERT INTO records VALUES(?,?,?,?) ON CONFLICT(tenant,kind,id) DO UPDATE SET data=excluded.data",
    )
    .run(
      tenant,
      "credential",
      ref,
      JSON.stringify({
        iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"),
        data: encrypted.toString("base64"),
      }),
    );
  store.audit(tenant, "controller", "credential.rotated", ref);
  return { ref };
}
export function readSecret(store, tenant, ref) {
  const r = store.get(tenant, "credential", id(ref));
  if (!r) throw new OpsError(404, "Credential reference missing.");
  const d = createDecipheriv(
    "aes-256-gcm",
    key(store.root),
    Buffer.from(r.iv, "base64"),
  );
  d.setAAD(Buffer.from(tenant + "\0" + ref));
  d.setAuthTag(Buffer.from(r.tag, "base64"));
  return Buffer.concat([
    d.update(Buffer.from(r.data, "base64")),
    d.final(),
  ]).toString("utf8");
}
export function revokeSecret(store, tenant, ref) {
  id(ref);
  store.db
    .prepare(
      "DELETE FROM records WHERE tenant=? AND kind='credential' AND id=?",
    )
    .run(tenant, ref);
  store.audit(tenant, "controller", "credential.revoked", ref);
}
export function generatePassword() {
  return randomBytes(32).toString("base64url");
}
