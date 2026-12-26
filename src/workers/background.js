import { connectDb } from "../db/connection.js";
import { setting } from "../env.js";
import { redact } from "../redact.js";
import { claimMs, hasClaimed, renewClaims } from "../services/claims.js";
import { deliverDue } from "../services/notifications.js";
import { recoverStuckTasks } from "../services/recovery.js";
import { outdated } from "../version.js";

// Runs while an agent has the bot open: resends Discord messages and frees stuck tasks.
// server.js runs it too and adds its own jobs. It only reads git, never changes it: switching branches in the background could disturb the user.
export function startWorker(jobs = []) {
  const seconds = Number(setting("TASKBOT_WORKER_SECONDS") || 15);
  if (!seconds) return async () => {};
  let running;
  let lastError = "";
  const work = async () => {
    try {
      const old = outdated();
      if (old) throw new Error(old); // the new processes do this work
      await connectDb();
      await recoverStuckTasks();
      for (const job of jobs) await job();
      await deliverDue();
      lastError = "";
    } catch (e) {
      if (e.message !== lastError) console.error(`[task-bot] worker: ${e.message}`);
      lastError = e.message;
    }
  };
  const tick = () => { running ||= work().finally(() => { running = undefined; }); };
  const timer = setInterval(tick, seconds * 1000);
  tick();
  // resolves once the current round is over
  return async () => {
    clearInterval(timer);
    await running;
  };
}

// Renews the claims of one owner while this process lives. Separate from the worker, which can be switched off.
export function keepClaims(owner) {
  let lastError = "";
  const timer = setInterval(async () => {
    if (!hasClaimed(owner)) return; // do not open the database for nothing
    try {
      await renewClaims(owner);
      lastError = "";
    } catch (e) {
      if (e.message !== lastError) console.error(`[task-bot] claims: ${redact(e.message)}`);
      lastError = e.message;
    }
  }, claimMs() / 5);
  return () => clearInterval(timer);
}
