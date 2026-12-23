import { inTransaction, isDuplicateKey } from "../db/connection.js";
import { agentName } from "../domain/agents.js";
import { MAX_REPORTS, MAX_STORED, MAX_TEXT } from "../domain/memory.js";
import { BotError } from "../errors.js";
import { branchTip } from "../git/branch.js";
import { planEntries } from "../memory/plan.js";
import { sanitize } from "../memory/sanitize.js";
import { TaskMemory, TestRun } from "../models/index.js";
import { clean } from "../reports/text.js";
import { countReports, entriesOf } from "../repositories/memory.js";
import { sleep } from "../util.js";

export const writer = ({ client, session }) => ({ agent: clean(agentName(client), 100), client: clean(client || "unknown", 100), session });

// inputs: [{ kind, text, supersedes, resolves }] -> { added, notes }. All are saved or none.
export async function remember(root, task, inputs, meta, { max = MAX_TEXT } = {}) {
  const notes = new Set();
  const cleaned = inputs.map((input) => {
    const { text, notes: found } = sanitize(input.text, max);
    if (!text) throw new BotError("MEMORY_INVALID", "text khali hai. Kuch save nahi hua.");
    found.forEach((n) => notes.add(n));
    return { ...input, text };
  });
  const shared = { ...writer(meta), project: task.project, task: task._id, commit: (await branchTip(root, task.branch))?.commit };

  // The unique number is the lock: if someone else wrote meanwhile, plan again on the new state.
  for (let attempt = 1; ; attempt++) {
    const added = planEntries(await entriesOf(task._id), cleaned);
    if (!added.length) return { added, notes: [...notes] };
    try {
      await inTransaction((session) => TaskMemory.create(added.map((e) => ({ ...e, ...shared })), { session, ordered: true }));
      return { added, notes: [...notes] };
    } catch (e) {
      if (!isDuplicateKey(e) || attempt >= 20) throw e;
      await sleep(Math.random() * 50 * attempt);
    }
  }
}

// Called by start_task, again after a crash.
export async function rememberRequirements(root, task, meta, { reused }) {
  if ((await entriesOf(task._id)).some((e) => e.kind === "requirement")) return;
  const text = [
    task.title, task.description,
    task.checklist.map((c) => `- ${c}`).join("\n"),
    reused && `Issue #${task.issue} pehle se maujood tha: us ka apna text bhi parho.`,
  ].filter(Boolean).join("\n\n");
  await remember(root, task, [{ kind: "requirement", text }], meta, { max: MAX_STORED });
}

export async function saveReports(task, results, { commit, meta }) {
  if ((await countReports(task._id)) + results.length > MAX_REPORTS)
    throw new BotError("TOO_MANY_REPORTS", `Is task par ${MAX_REPORTS} test reports ki had poori ho chuki hai. run_task_checks istemal karo.`);
  await TestRun.create(results.map((r) => ({ ...r, source: "reported", ...writer(meta), project: task.project, task: task._id, commit })), { ordered: true });
}
