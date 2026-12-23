import { z } from "zod";
import { MAX_TEXT } from "../domain/memory.js";
import { sanitize } from "../memory/sanitize.js";
import { findById } from "../repositories/tasks.js";
import { remember } from "../services/memory.js";
import { projectDir } from "./common.js";
import { handler as updateTask } from "./update.js";

export const name = "report_blocker";
export const config = {
  description:
    "Kaam ruk gaya: task ko blocked karta hai, GitHub issue aur Discord par batata hai, aur rukawat memory mein likhta hai. Current branch ke task par. Rukawat khatam ho to update_task status: in_progress, aur save_task_memory se entry resolve karo.",
  inputSchema: z.strictObject({
    project_dir: projectDir,
    reason: z.string().trim().min(1).max(1200).describe("Kya cheez rok rahi hai"),
    needs: z.string().trim().min(1).max(300).optional().describe("Kis se kya chahiye, e.g. 'client se API access'"),
    tried: z.string().trim().min(1).max(400).optional().describe("Ab tak kya koshish ki"),
  }),
};

export async function handler({ project_dir, reason, needs, tried }, meta) {
  const { text, notes } = sanitize([reason, needs && `Chahiye: ${needs}`, tried && `Koshish: ${tried}`].filter(Boolean).join("\n"), MAX_TEXT);
  const updated = await updateTask({ project_dir, note: text, status: "blocked" }, meta);
  const task = await findById(meta.task);

  // The task is blocked and announced by now, so a problem here is reported, not thrown.
  let memory;
  let id = null;
  try {
    const { added } = await remember(project_dir || process.cwd(), task, [{ kind: "blocker", text }], meta);
    id = added[0]?.seq ?? null;
    memory = id ? `M${id} blocker` : "ye rukawat pehle se likhi hui hai";
  } catch (e) {
    memory = `⚠️ save nahi hui: ${e.message}`;
  }
  return {
    text: [`⛔ TB-${task.number} blocked`, updated, `- Memory: ${memory}`, ...notes.map((n) => `- Note: ${n}`)].join("\n"),
    data: { task: task.number, status: task.status, memory_id: id, notes },
  };
}
