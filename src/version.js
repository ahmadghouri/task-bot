// The code of a running process stays as it was at its start. After an update, old and new processes share one queue,
// so an old one must notice and leave the work to the new ones.
import path from "node:path";
import { BOT_DIR } from "./env.js";
import { readJson } from "./util.js";

function onDisk() {
  try {
    return readJson(process.env.TASKBOT_PACKAGE_FILE || path.join(BOT_DIR, "package.json"))?.version; // tests use a file of their own
  } catch {
    return undefined; // being written right now
  }
}

export const VERSION = onDisk() || "0.0.0";

// -> what to do about it, or "" while this process is up to date
export function outdated() {
  const now = onDisk();
  if (!now || now === VERSION) return "";
  return `Task Bot update ho chuka hai (${VERSION} → ${now}) lekin ye purana process hai, is liye Discord messages queue mein ruke hain. User se kaho: is VS Code window ko reload kare (Ctrl+Shift+P → Developer: Reload Window).`;
}
