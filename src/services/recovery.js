import { findStuckTesting } from "../repositories/tasks.js";
import { transition } from "./tasks.js";

// Tests that were running when an agent died count as "not run".
export async function recoverStuckTasks(project) {
  for (const task of await findStuckTesting(project)) {
    await transition(task, "in_progress", { note: "Tests ke dauran agent band ho gaya tha" }).catch((e) => {
      if (e.code !== "STALE_TASK") throw e; // another agent recovered it first
    });
  }
}
