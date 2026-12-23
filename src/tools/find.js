import { z } from "zod";
import { BotError } from "../errors.js";
import { ghRetry } from "../exec.js";
import { branchTip } from "../git/branch.js";
import { findOpenIssue } from "../github.js";
import { clean } from "../reports/text.js";
import { rank, searchTasks, tasksOf, wordsOf } from "../repositories/search.js";
import { findActiveByTitle } from "../repositories/tasks.js";
import { openProject } from "../services/projects.js";
import { titleKey } from "../util.js";
import { projectDir } from "./common.js";
import { branchFor } from "./start.js";

export const name = "find_existing_task";
export const config = {
  description:
    "start_task se pehle dekho ke ye kaam pehle se hai ya nahi: bot ke tasks aur GitHub issues mein text, issue number ya branch se dhoondta hai. Kuch banata ya badalta nahi.",
  inputSchema: z.strictObject({
    project_dir: projectDir,
    query: z.string().trim().min(1).max(200).optional().describe("Task ka title ya alfaaz, ya TB-12"),
    issue: z.number().int().min(1).optional().describe("GitHub issue number"),
    branch: z.string().trim().min(1).max(250).optional(),
  }),
};
const LIMIT = 10;

// A failed lookup is an error: "not found" would lead to a duplicate.
const failed = (out) => new BotError("GITHUB_SEARCH_FAILED", "GitHub par search nahi ho saki, is liye 'nahi mila' nahi keh sakte. Dobara try karo.\n" + out);
function parse(r) {
  try {
    if (r.ok) return JSON.parse(r.out || "[]");
  } catch {}
  throw failed(r.out);
}

async function similarIssues(root, words) {
  if (!words.length) return [];
  const r = await ghRetry(root, "issue", "list", "--state", "all", "--limit", "50", "--json", "number,title,url,state", "--search", `${words.map((w) => `"${w}"`).join(" OR ")} in:title`);
  return rank(parse(r), words, (i) => i.title).slice(0, LIMIT);
}

async function issueByNumber(root, number) {
  const r = await ghRetry(root, "issue", "view", String(number), "--json", "number,title,url,state");
  if (!r.ok && /could not resolve to an? issue|not found/i.test(r.out)) return null;
  return parse(r);
}

export async function handler({ project_dir, query, issue, branch }, meta) {
  if (!query && !issue && !branch) throw new BotError("INPUT_INVALID", "query, issue ya branch mein se kam az kam ek do.");
  const { repo, project } = await openProject(project_dir, meta);
  const { root } = repo;
  const tasks = new Map();
  const issues = new Map();
  const add = (map, list) => list.filter(Boolean).forEach((i) => map.has(i.number) || map.set(i.number, i));
  const notes = [];

  const byNumber = query?.match(/^TB-(\d+)$/i);
  if (byNumber) add(tasks, await tasksOf({ project: project._id, number: Number(byNumber[1]) }));
  else if (query) {
    const words = wordsOf(query);
    // The first two are the checks start_task makes.
    const [same, open, likeTasks, likeIssues] = await Promise.all([
      findActiveByTitle(project._id, titleKey(query)), findOpenIssue(root, query), searchTasks(project._id, words, LIMIT), similarIssues(root, words),
    ]);
    if (same) notes.push(`Bilkul isi title ka task chal raha hai: TB-${same.number} [${same.status}]. Naya start_task mat chalao, resume_task chalao`);
    else if (open) notes.push(`Bilkul isi title ka open issue #${open.number} hai. start_task naya issue nahi banayega, yahi istemal karega`);
    add(tasks, [same, ...likeTasks]);
    add(issues, [open && { ...open, state: "OPEN" }, ...likeIssues]);
  }
  if (issue) {
    const [mine, onGithub, at] = await Promise.all([tasksOf({ project: project._id, issue }), issueByNumber(root, issue), branchFor(root, issue)]);
    add(tasks, mine);
    add(issues, [onGithub]);
    if (!onGithub) notes.push(`Issue #${issue} GitHub par nahi mila`);
    if (at) notes.push(`Issue #${issue} ki branch \`${clean(at, 250)}\` pehle se hai. resume_task ko ye branch do`);
  }
  if (branch) {
    const mine = await tasksOf({ project: project._id, branch });
    add(tasks, mine);
    if (!mine.length) notes.push(`Branch '${clean(branch, 250)}' ka koi task record nahi${(await branchTip(root, branch)) ? ", lekin branch git mein maujood hai" : ""}`);
  }

  const t = [...tasks.values()].map((k) => ({ task: k.number, title: clean(k.title, 200), status: k.status, active: k.active, issue: k.issue ?? null, branch: k.branch ?? null, pr_url: k.pr_url ?? null }));
  const i = [...issues.values()].map((k) => ({ number: k.number, title: clean(k.title, 200), state: k.state, url: k.url }));
  return {
    text: [
      t.length || i.length ? "🔎 Ye mila" : "🔎 Kuch nahi mila",
      ...notes.map((n) => `- 👉 ${n}`),
      ...(t.length ? ["\nBot ke tasks:", ...t.map((k) => `- TB-${k.task} #${k.issue ?? "-"} [${k.status}] ${k.title} (${k.branch ?? "branch nahi bani"})${k.pr_url ? ` PR: ${k.pr_url}` : ""}`)] : []),
      ...(i.length ? ["\nGitHub issues:", ...i.map((k) => `- #${k.number} [${k.state.toLowerCase()}] ${k.title} ${k.url}`)] : []),
    ].join("\n"),
    data: { found: Boolean(t.length || i.length), tasks: t, issues: i, notes },
  };
}
