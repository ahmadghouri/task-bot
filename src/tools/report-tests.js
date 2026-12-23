import { z } from "zod";
import { BotError } from "../errors.js";
import { git } from "../exec.js";
import { sanitize } from "../memory/sanitize.js";
import { short } from "../memory/verify.js";
import { clean } from "../reports/text.js";
import { saveReports } from "../services/memory.js";
import { openTask, projectDir } from "./common.js";

export const name = "report_tests";
const count = z.number().int().min(0).max(1_000_000).optional();
const result = z.strictObject({
  command: z.string().trim().min(1).max(500).describe("Jo command ya manual test chalaya"),
  passed: z.boolean(),
  tests_passed: count,
  tests_failed: count,
  note: z.string().trim().min(1).max(500).optional().describe("Mukhtasar baat. Poora output NAHI"),
});
export const config = {
  description:
    "Un tests ka nateeja likho jo tum ne bot ke BAHAR chalaye (e.g. manual ya browser test). Ye sirf tumhari report hai, verified nahi: finish_task ka gate is se pass NAHI hota aur reports mein nahi ginta. Asli checks ke liye run_task_checks.",
  inputSchema: z.strictObject({ project_dir: projectDir, results: z.array(result).min(1).max(10) }),
};

export async function handler({ project_dir, results }, meta) {
  const { repo, task } = await openTask(project_dir, meta);
  if (!task.active || task.status === "planning") throw new BotError("TASK_NOT_OPEN", `Task TB-${task.number} '${task.status}' hai, test report nahi ho sakti.`);
  const odd = results.find((r) => r.passed && r.tests_failed);
  if (odd) throw new BotError("INPUT_INVALID", `"${clean(odd.command, 100)}": passed: true hai lekin tests_failed ${odd.tests_failed}. Kuch save nahi hua.`);
  const status = await git(repo.root, "status", "--porcelain");
  if (!status.ok) throw new BotError("GIT_FAILED", "git status fail:\n" + status.out);
  const head = await git(repo.root, "rev-parse", "HEAD");
  const commit = status.out || !head.ok ? undefined : head.out;

  const cleaned = results.map((r) => ({ ...r, command: clean(sanitize(r.command, 500).text, 500), ...(r.note && { note: sanitize(r.note, 500).text }) }));
  await saveReports(task, cleaned, { commit, meta });
  return {
    text: [
      `📝 TB-${task.number}: agent ki test report save ho gayi (verified NAHI)`,
      ...cleaned.map((r) => `- ${r.passed ? "pass" : "FAIL"}: ${r.command}`),
      `- Commit: ${commit ? short(commit) : "uncommitted changes ke saath, is liye kisi commit se nahi juri"}`,
      "\nfinish_task ka gate is se pass nahi hota. Bot se verify karwane ke liye run_task_checks chalao.",
    ].join("\n"),
    data: { task: task.number, verified: false, source: "reported", commit: commit ?? null, saved: cleaned.length },
  };
}
