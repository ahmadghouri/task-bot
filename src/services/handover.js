import { agentName } from "../domain/agents.js";
import { Task } from "../models/index.js";
import { clean } from "../reports/text.js";
import { findById } from "../repositories/tasks.js";
import { record } from "./tasks.js";

// Called when an agent takes the task over with resume_task. Another session of the same agent is not a handover.
export async function handOver(task, meta, commit) {
  const client = clean(meta.client, 100);
  if (!client) return { task };
  const to = agentName(client);
  if (task.client ? agentName(task.client) === to : task.agent === to) {
    if (!task.client) await Task.updateOne({ _id: task._id, client: { $exists: false } }, { $set: { client } });
    return { task };
  }
  const from = task.client ? task.agent : `${task.agent} (us ka client record mein nahi tha)`;
  const note = `Handover: ${from} → ${to}${commit ? `, commit ${commit.slice(0, 7)} par` : ""}`;
  try {
    return { task: await record(task, { type: "handover", set: { client, agent: to }, note, when: { client: task.client ?? { $exists: false } } }), note };
  } catch (e) {
    if (e.code !== "STALE_TASK") throw e;
    return { task: await findById(task._id), note: "Isi waqt doosre agent ne bhi ye task uthaya hai. task_status dekho, do agents ek branch par kaam na karein." };
  }
}
