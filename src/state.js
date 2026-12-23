// Task records: <shared .git>/taskbot-state.json, one file for all worktrees of a repo.
import fs from "node:fs";
import path from "node:path";
import { BotError } from "./errors.js";
import { atomicWrite, readJson, sleep } from "./util.js";

const statePath = (repo) => path.join(repo.commonDir, "taskbot-state.json");

export function loadState(repo) {
  const file = statePath(repo);
  try {
    const s = readJson(file);
    if (s === null) return { tasks: {} };
    if (typeof s !== "object" || typeof s.tasks !== "object" || !s.tasks) throw new Error("tasks missing");
    return s;
  } catch (e) {
    throw new BotError(
      "STATE_CORRUPT",
      `Task record parha nahi ja saka: ${file} (${e.message}).\n` +
        `Bot ne isay chhera nahi. Pichli copy ${file}.bak mein hai (agar maujood ho): dekh kar usay wapas rakhein.`
    );
  }
}

// The only way to change state: re-reads under a lock, so no writer can undo another one.
export function updateState(repo, change) {
  return withLock(repo, "state", 15_000, () => {
    const file = statePath(repo);
    const s = loadState(repo);
    const result = change(s);
    if (fs.existsSync(file)) fs.copyFileSync(file, file + ".bak");
    atomicWrite(file, JSON.stringify(s, null, 2));
    return result;
  });
}

function ownerIsGone(file) {
  try {
    const pid = Number(fs.readFileSync(file, "utf8"));
    if (!pid) return Date.now() - fs.statSync(file).mtimeMs > 30_000; // created, pid not written yet
    process.kill(pid, 0);
    return false;
  } catch (e) {
    return e.code === "ESRCH";
  }
}

export async function withLock(repo, name, waitMs, fn) {
  const file = path.join(repo.commonDir, `taskbot-${name}.lock`);
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: "wx" });
      break;
    } catch (e) {
      if (!["EEXIST", "EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e;
      if (ownerIsGone(file)) {
        fs.rmSync(file, { force: true });
        continue;
      }
      if (Date.now() > deadline)
        throw new BotError("LOCKED", `Doosra agent isi repo par kaam kar raha hai (${path.basename(file)}). Thori dair baad dobara try karo.`);
      await sleep(40);
    }
  }
  try {
    return await fn();
  } finally {
    fs.rmSync(file, { force: true, maxRetries: 5, retryDelay: 20 });
  }
}
