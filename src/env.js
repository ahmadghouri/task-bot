import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWrite } from "./util.js";

export const BOT_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Tests point this at a file of their own.
const envFile = () => process.env.TASKBOT_ENV_FILE || path.join(BOT_DIR, ".env");

export function fileSettings() {
  let raw;
  try {
    raw = fs.readFileSync(envFile(), "utf8");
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

// Changes one line of .env and keeps the rest as it is. null removes the line.
export function saveSetting(name, value) {
  if (!/^[A-Z_][A-Z0-9_]*$/.test(name) || /[\r\n]/.test(value ?? "")) throw new Error("setting name or value is not valid");
  let raw = "";
  try {
    raw = fs.readFileSync(envFile(), "utf8");
  } catch (e) {
    if (e.code !== "ENOENT") throw e; // an unreadable file must not be replaced by an empty one
  }
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const lines = raw ? raw.replace(/\r?\n$/, "").split(/\r?\n/) : [];
  const isIt = (line) => new RegExp(`^\\uFEFF?\\s*${name}\\s*=`).test(line);
  const at = lines.findIndex(isIt);
  const kept = lines.filter((line) => !isIt(line));
  if (value !== null) kept.splice(at < 0 ? kept.length : at, 0, `${name}=${value}`);
  atomicWrite(envFile(), kept.join(eol) + eol);
}

export const settingNames = () => [...new Set([...Object.keys(process.env), ...Object.keys(fileSettings())])];

// Read on each use, so adding the webhook to .env needs no restart. Real env vars win.
export function setting(name) {
  return process.env[name] ?? fileSettings()[name] ?? "";
}
