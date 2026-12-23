import fs from "node:fs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function slugify(title) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
  return slug || "task"; // titles without Latin letters (e.g. Urdu script)
}

// Duplicate detection compares whole titles, never slugs: slugs drop non-Latin text and truncate.
export const titleKey = (t) => t.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

export function humanDuration(ms) {
  if (!isFinite(ms) || ms < 0) return "?";
  const m = Math.round(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return m + "m";
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

const BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);

// Windows can refuse a rename for a moment while another process reads the file.
export function atomicWrite(file, content) {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmp, content);
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (e) {
      if (!BUSY.has(e.code) || i >= 40) {
        fs.rmSync(tmp, { force: true });
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
}

// null = file does not exist. Invalid JSON throws, so callers can never mistake it for "empty".
export function readJson(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
  return JSON.parse(raw.replace(/^\uFEFF/, ""));
}
