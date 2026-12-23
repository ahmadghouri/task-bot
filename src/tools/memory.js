import { z } from "zod";
import { MAX_TEXT, MEMORY_KINDS } from "../domain/memory.js";
import { remember } from "../services/memory.js";
import { pickTask, projectDir, taskNumber } from "./common.js";

export const name = "save_task_memory";
const entry = z.strictObject({
  kind: z.enum(MEMORY_KINDS).optional().describe("Entry ki qisam. supersedes/resolves ke saath na do to purani entry wali"),
  text: z.string().trim().min(1).max(MAX_TEXT).describe("Baat apne alfaaz mein, mukhtasar. Code, secrets ya customer data NAHI"),
  supersedes: z.number().int().min(1).optional().describe("Us purani entry ka number (M4 ke liye 4) jis ki jagah ye leti hai"),
  resolves: z.number().int().min(1).optional().describe("Us bug/rukawat/baqi kaam ka number jo is se khatam hua. text mein batao kaise"),
});
export const config = {
  description:
    "Task ki yaad-dasht mein likho taake agla agent (Claude Code / Codex / Cursor) wahin se chale: faislay, plan, architecture, bugs, asal wajah, fixes, baqi kaam, agla qadam. Purani entry mit-ti nahi, nayi usay supersede ya resolve karti hai. Rukawat ke liye report_blocker. Badli hui files aur test results mat likho, wo git aur checks se khud aate hain.",
  inputSchema: z.strictObject({ project_dir: projectDir, task: taskNumber.optional(), entries: z.array(entry).min(1).max(10) }),
};

export async function handler({ project_dir, task: number, entries }, meta) {
  const { repo, task } = await pickTask({ project_dir, task: number }, meta);
  const { added, notes } = await remember(repo.root, task, entries, meta);
  const line = (e) => `- M${e.seq} ${e.kind}${e.supersedes ? ` (M${e.supersedes} ki jagah)` : ""}${e.resolves ? ` (M${e.resolves} resolve)` : ""}`;
  const skipped = entries.length - added.length;
  return {
    text: [
      added.length ? `✅ TB-${task.number} ki memory mein save ho gaya` : "Ye entries pehle se memory mein hain, dobara save nahi ki",
      ...added.map(line),
      ...(added.length && skipped ? [`- Note: ${skipped} entry pehle se maujood thi`] : []),
      ...notes.map((n) => `- Note: ${n}`),
    ].join("\n"),
    data: { task: task.number, saved: added.map((e) => ({ id: e.seq, kind: e.kind, supersedes: e.supersedes ?? null, resolves: e.resolves ?? null })), already_there: skipped, notes },
  };
}
