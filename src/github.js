import { gh, ghRetry, withBodyFile } from "./exec.js";
import { BotError } from "./errors.js";
import { titleKey } from "./util.js";

const LABEL_COLORS = {
  bug: "d73a4a", enhancement: "a2eeef", documentation: "0075ca",
  chore: "cfd3d7", refactor: "c5def5",
  "high priority": "b60205", "medium priority": "fbca04", "low priority": "0e8a16",
};

export async function applyLabels(root, issue, labels) {
  const applied = [];
  for (const name of labels) {
    await gh(root, "label", "create", name, "--color", LABEL_COLORS[name] || "1d76db"); // fails when it exists
    const r = await ghRetry(root, "issue", "edit", String(issue), "--add-label", name);
    if (r.ok) applied.push(name);
  }
  return applied;
}

// where: { cwd } inside a clone, or { repo } ("github.com/owner/name") when there is none.
async function view(kind, ref, fields, { cwd, repo }) {
  const r = await ghRetry(cwd, kind, "view", String(ref), ...(repo ? ["--repo", repo] : []), "--json", fields);
  try {
    if (r.ok) return JSON.parse(r.out);
  } catch {}
  throw new BotError("GITHUB_UNAVAILABLE", `GitHub se ${kind} ki halat nahi mili:\n${r.out}`);
}

export const viewIssue = (number, where) => view("issue", number, "state,closedAt,updatedAt", where);

const PR_FIELDS = "state,isDraft,mergedAt,updatedAt,headRefOid,reviewDecision,reviews";
export const viewPr = (url, where) =>
  view("pr", url, `${PR_FIELDS},statusCheckRollup`, where).catch((e) => {
    // A token without access to checks must not hide a merge.
    if (!/not accessible|statusCheckRollup/i.test(e.message)) throw e;
    return view("pr", url, PR_FIELDS, where);
  });

// The output of the failed steps of one GitHub Actions job. ok: false while it still runs or when the log is gone.
export const failedJobLog = (job, { cwd, repo }) =>
  ghRetry(cwd, "run", "view", ...(repo ? ["--repo", repo] : []), "--job", String(job), "--log-failed");

const PAGE = 200;

// A failed lookup must stop the task: treating it as "not found" creates duplicates.
export async function findOpenIssue(root, title) {
  const list = async (...extra) => {
    const r = await ghRetry(root, "issue", "list", "--state", "open", "--limit", String(PAGE), "--json", "number,title,url", ...extra);
    try {
      if (r.ok) return JSON.parse(r.out || "[]");
    } catch {}
    throw new BotError("GITHUB_SEARCH_FAILED", "GitHub par duplicate check nahi ho saka, is liye issue nahi banaya. Dobara try karo.\n" + r.out);
  };
  const same = (i) => titleKey(i.title) === titleKey(title);
  const recent = await list(); // unlike search, this is never behind
  const hit = recent.find(same);
  if (hit || recent.length < PAGE) return hit;
  return (await list("--search", `${title.replace(/["\\:]/g, " ")} in:title`)).find(same);
}

export async function createIssue(root, title, body) {
  const r = await withBodyFile(body, (f) => gh(root, "issue", "create", "--title", title, "--body-file", f));
  if (!r.ok) throw new BotError("ISSUE_CREATE_FAILED", "Issue nahi bana:\n" + r.out);
  const url = r.out.split(/\s+/).pop();
  const number = Number(url.match(/\/(\d+)$/)?.[1]);
  if (!number) throw new BotError("ISSUE_CREATE_FAILED", "Issue number nahi mila: " + r.out);
  return { number, url };
}

export const issueBody = (root, issue) => ghRetry(root, "issue", "view", String(issue), "--json", "body", "-q", ".body");
export const editIssueBody = (root, issue, body) =>
  withBodyFile(body, (f) => ghRetry(root, "issue", "edit", String(issue), "--body-file", f));
export const commentIssue = (root, issue, body) =>
  withBodyFile(body, (f) => gh(root, "issue", "comment", String(issue), "--body-file", f));

const START = "<!-- task-bot:start -->";
const END = "<!-- task-bot:end -->";

// The bot only ever writes between its own markers. Text written by people stays as it is.
export function mergeIssueBody(existing, { description, checklist, branch, agent }) {
  const a = existing.indexOf(START);
  const b = existing.indexOf(END);
  const human = (a >= 0 && b > a ? existing.slice(0, a) + existing.slice(b + END.length) : existing).trimEnd();
  const parts = [];
  if (!human.includes(description.trim())) parts.push(description.trim());
  const todo = checklist.filter((c) => !human.includes(c));
  if (todo.length) parts.push("## Acceptance criteria\n" + todo.map((c) => `- [ ] ${c}`).join("\n"));
  if (branch) parts.push(`## Branch\n\`${branch}\``, `**Assigned agent:** ${agent}`);
  return `${human ? human + "\n\n" : ""}${START}\n${parts.join("\n\n")}\n${END}`;
}

const label = (line) => titleKey(line.replace(/^\s*[-*] \[[ xX]\]\s*/, ""));

// The items of the task's checklist that are ticked in the issue, by the bot or by a person.
export function doneItems(body, checklist) {
  const ticked = new Set(body.split("\n").filter((l) => /^\s*[-*] \[[xX]\]/.test(l)).map(label));
  return checklist.filter((item) => ticked.has(titleKey(item)));
}

// Ticks at most one line per item; an item that fits several lines is left for the agent to spell out.
export function tickItems(body, items) {
  const lines = body.split("\n");
  const ticked = [];
  const unmatched = [];
  for (const item of items) {
    const key = titleKey(item);
    if (!key) continue;
    const open = lines.flatMap((l, i) => (/^\s*[-*] \[ \]/.test(l) ? [i] : []));
    const exact = open.filter((i) => label(lines[i]) === key);
    const close = (l) => l && (l.includes(key) || key.includes(l));
    const hits = exact.length ? exact.slice(0, 1) : open.filter((i) => close(label(lines[i])));
    if (hits.length === 1) {
      lines[hits[0]] = lines[hits[0]].replace("[ ]", "[x]");
      ticked.push(item);
    } else unmatched.push(item);
  }
  return { body: lines.join("\n"), ticked, unmatched };
}

export const findPr = (root, branch, state) => listPr(branch, { cwd: root }, state);
export const prOfBranch = async (branch, where) => (await listPr(branch, where, "all"))?.url;

async function listPr(branch, { cwd, repo }, state = "open") {
  const r = await ghRetry(cwd, "pr", "list", ...(repo ? ["--repo", repo] : []), "--head", branch, "--state", state, "--json", "url,isDraft,state");
  try {
    if (r.ok) return JSON.parse(r.out || "[]")[0];
  } catch {}
  throw new BotError("PR_LOOKUP_FAILED", "PR check nahi ho saka. Dobara try karo.\n" + r.out);
}
