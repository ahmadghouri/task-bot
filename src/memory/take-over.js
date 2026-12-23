// The part of resume_task about memory: who takes over, what the last agent left, and whether it still holds.
import { branchTip } from "../git/branch.js";
import { clean } from "../reports/text.js";
import { entriesOf } from "../repositories/memory.js";
import { handOver } from "../services/handover.js";
import { dependencyWarnings, linksOf } from "../services/links.js";
import { withState } from "./plan.js";
import { checkLines, verify } from "./verify.js";

export async function takeOver(repo, task, meta) {
  const taken = await handOver(task, meta, (await branchTip(repo.root, task.branch))?.commit);
  const entries = await entriesOf(task._id);
  const checked = await verify(repo, taken.task, entries);
  const { dependencies } = await linksOf(task);
  const open = withState(entries).filter((e) => e.state === "current");
  const next = open.findLast((e) => e.kind === "next_step");
  return [
    ...(taken.note ? [`- ${taken.note}`] : []),
    ...checkLines(checked).map((l) => `- Record check: ${l}`),
    ...dependencyWarnings(dependencies).map((w) => `- Dependency: ⚠️ ${w}`),
    ...(next ? [`- Pichla tajweez kiya hua qadam (M${next.seq}, ${next.agent}): ${clean(next.text)}`] : []),
    ...(open.length ? [`- Memory: ${open.length} khuli entries. Poora handover: get_task_context`] : []),
  ];
}
