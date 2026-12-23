import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BOT_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Read on each use, so adding the webhook to .env needs no restart. Real env vars win.
export function setting(name) {
  if (name in process.env) return process.env[name];
  let raw;
  try {
    raw = fs.readFileSync(path.join(BOT_DIR, ".env"), "utf8");
  } catch {
    return "";
  }
  for (const line of raw.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/);
    if (m && m[1] === name) return m[2].replace(/^["']|["']$/g, "");
  }
  return "";
}
