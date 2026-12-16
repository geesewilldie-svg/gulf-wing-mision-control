import { createHash } from "node:crypto";
export class OpsError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function text(v, max = 500, empty = false) {
  if (
    typeof v !== "string" ||
    v.length > max ||
    (!empty && !v.trim()) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)
  )
    throw new OpsError(400, "Invalid text field.");
  return v.trim();
}
export function id(v) {
  const s = text(v, 80);
  if (!/^[a-zA-Z0-9_-]+$/.test(s))
    throw new OpsError(400, "Invalid identifier.");
  return s;
}
export function email(v) {
  const s = text(v ?? "", 240, true).toLowerCase();
  if (s && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
    throw new OpsError(400, "Invalid business email.");
  return s;
}
export const hash = (v) =>
  createHash("sha256")
    .update(typeof v === "string" ? v : JSON.stringify(v))
    .digest("hex");
export const normalize = (v) =>
  String(v ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export function date(v) {
  if (!v) return "";
  const s = text(v, 10);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
    !Number.isFinite(Date.parse(s + "T00:00:00Z")) ||
    new Date(s + "T00:00:00Z").toISOString().slice(0, 10) !== s
  )
    throw new OpsError(400, "License dates must be YYYY-MM-DD.");
  return s;
}
export function parseCSV(input) {
  if (typeof input !== "string" || Buffer.byteLength(input) > 1_000_000)
    throw new OpsError(413, "CSV limit is 1 MB.");
  const rows = [];
  let row = [],
    cell = "",
    quoted = false,
    closed = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else cell += c;
    } else if (c === '"') {
      if (cell || closed) throw new OpsError(400, "Malformed CSV quoting.");
      quoted = true;
    } else if (c === "," || c === "\n" || c === "\r") {
      row.push(cell);
      cell = "";
      closed = false;
      if (c !== ",") {
        if (c === "\r" && input[i + 1] === "\n") i++;
        if (row.some((x) => x.trim())) rows.push(row);
        row = [];
      }
    } else {
      if (closed) throw new OpsError(400, "Malformed CSV quoting.");
      cell += c;
    }
    if (cell.length > 4000 || rows.length > 1001)
      throw new OpsError(413, "CSV exceeds 1,000 rows or field limit.");
  }
  if (quoted) throw new OpsError(400, "Unclosed CSV quote.");
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  if (rows.length < 2 || rows.length > 1001)
    throw new OpsError(400, "Provide headers and 1–1,000 records.");
  const headers = rows.shift().map((x) =>
    x
      .replace(/^\ufeff/, "")
      .trim()
      .toLowerCase(),
  );
  const allowed = [
    "license_id",
    "name",
    "email",
    "phone",
    "address",
    "issued_date",
    "status",
    "source_url",
  ];
  if (
    !headers.includes("license_id") ||
    !headers.includes("name") ||
    new Set(headers).size !== headers.length ||
    headers.some((x) => !allowed.includes(x))
  )
    throw new OpsError(
      400,
      "Use unique canonical headers: license_id,name,email,phone,address,issued_date,status,source_url.",
    );
  return rows.map((r, i) => {
    if (r.length !== headers.length)
      throw new OpsError(400, `Column mismatch on row ${i + 2}.`);
    const o = Object.fromEntries(headers.map((h, j) => [h, r[j]]));
    let url = "";
    if (o.source_url) {
      try {
        const u = new URL(o.source_url);
        if (u.protocol !== "https:" || u.username || u.password) throw Error();
        url = text(u.href, 1000);
      } catch {
        throw new OpsError(400, "Source URLs must be public HTTPS references.");
      }
    }
    return {
      licenseId: text(o.license_id, 120),
      name: text(o.name, 160),
      email: email(o.email),
      phone: text(o.phone ?? "", 60, true),
      address: text(o.address ?? "", 400, true),
      issuedDate: date(o.issued_date),
      licenseStatus: text(o.status ?? "", 80, true),
      sourceUrl: url,
    };
  });
}
