import { connectDb } from "../db/connection.js";
import { setting } from "../env.js";
import { deliverDue } from "../services/notifications.js";
import { recoverStuckTasks } from "../services/recovery.js";

// Runs while an agent has the bot open: resends Discord messages and frees stuck tasks.
// It never touches git: switching branches in the background could disturb the user.
export function startWorker() {
  const seconds = Number(setting("TASKBOT_WORKER_SECONDS") || 15);
  if (!seconds) return () => {};
  let running = false;
  let lastError = "";
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await connectDb();
      await recoverStuckTasks();
      await deliverDue();
      lastError = "";
    } catch (e) {
      if (e.message !== lastError) console.error(`[task-bot] worker: ${e.message}`);
      lastError = e.message;
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, seconds * 1000);
  tick();
  return () => clearInterval(timer);
}
