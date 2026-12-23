import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BOT_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export function fileSettings() {
  let raw;
  try {
    raw = fs.readFileSync(path.join(BOT_DIR, ".env"), "utf8");
  } catch {
    return {};
  }
  const found = {};
  for (const line of raw.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/);
    if (m) found[m[1]] ??= m[2].replace(/^["']|["']$/g, "");
  }
  return found;
}

// Read on each use, so adding the webhook to .env needs no restart. Real env vars win.
export function setting(name) {
  return process.env[name] ?? fileSettings()[name] ?? "";
}
