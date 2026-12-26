// Coder, tester and reviewer on one task. The agents are the user's own sessions; the bot starts none and merges nothing.
import { isDuplicateKey } from "../db/connection.js";
import { withLease } from "../db/lease.js";
import { agentName } from "../domain/agents.js";
import { isOpen } from "../domain/ready.js";
import { contradiction, DEFAULT_ROUNDS, MAX_MEMBERS, MAX_REVIEWS, MAX_ROUNDS, MAX_TEXT, nameKey, reviewState } from "../domain/team.js";
import { BotError } from "../errors.js";
import { gh, ghRetry, git, withBodyFile } from "../exec.js";
import { branchTip } from "../git/branch.js";
import { sanitize } from "../memory/sanitize.js";
import { Task, TaskReview, Team } from "../models/index.js";
import { CONFIG_FILE } from "../repo.js";
import { clean, escapeMd } from "../reports/text.js";
import { findById } from "../repositories/tasks.js";
import { record, transition } from "./tasks.js";

export const short = (sha) => sha.slice(0, 7);
export const teamOf = (task) => Team.findOne({ task }).lean();
export const lastReview = (task) => TaskReview.findOne({ task }).sort({ seq: -1 }).lean();

const invalid = (why) => new BotError("CONFIG_INVALID", `${CONFIG_FILE}: ${why} User isay theek kare.`);
export function reviewSettings({ require_review = false, max_review_rounds = DEFAULT_ROUNDS }) {
  if (typeof require_review !== "boolean") throw invalid(`"require_review" true ya false ho.`);
  if (!Number.isInteger(max_review_rounds) || max_review_rounds < 1 || max_review_rounds > MAX_ROUNDS) throw invalid(`"max_review_rounds" 1 se ${MAX_ROUNDS} tak ka number ho.`);
  return { required: require_review, rounds: max_review_rounds };
}

export async function requireTeam(task) {
  const team = await teamOf(task._id);
  if (!team) throw new BotError("NO_TEAM", `TB-${task.number} ki team nahi hai. Coder pehle start_team chalaye.`);
  return team;
}

export async function openTeam(task, rounds) {
  const upsert = () => Team.findOneAndUpdate(
    { task: task._id }, { $setOnInsert: { task: task._id, project: task.project, round_step: rounds, rounds_allowed: rounds } }, { upsert: true, returnDocument: "after" }
  ).lean();
  return upsert().catch((e) => (isDuplicateKey(e) ? upsert() : Promise.reject(e)));
}

// One name has one role for the whole task, also after the agent is gone: nobody reviews their own work.
export async function addMember(team, role, name, meta) {
  const key = nameKey(name);
  const member = { role, name, key, client: clean(agentName(meta.client), 100), sessions: [meta.session], at: new Date() };
  const added = await Team.findOneAndUpdate(
    { _id: team._id, "members.key": { $ne: key }, [`members.${MAX_MEMBERS - 1}`]: { $exists: false } }, { $push: { members: member } }, { returnDocument: "after" }
  ).lean();
  if (added) return { team: added, isNew: true };
  const now = await Team.findById(team._id).lean();
  const known = now.members.find((m) => m.key === key);
  if (!known) throw new BotError("TEAM_FULL", `Is task par ${MAX_MEMBERS} naam pehle se hain. User se poocho.`);
  if (known.role !== role) throw new BotError("ROLE_CONFLICT", `"${known.name}" is task par pehle se ${known.role} hai, ${role} nahi ban sakta. ${role} koi doosra agent ho, apne asal naam ke saath.`);
  await Team.updateOne({ _id: team._id, members: { $elemMatch: { key, "sessions.49": { $exists: false } } } }, { $addToSet: { "members.$.sessions": meta.session } });
  return { team: now, isNew: false };
}

// Only when every round is used, so a repeated call does not add more.
export async function addRounds(team) {
  const next = await Team.findOneAndUpdate(
    { _id: team._id, rounds_allowed: team.rounds_allowed, $expr: { $gte: ["$rounds_used", "$rounds_allowed"] } }, { $inc: { rounds_allowed: team.round_step } }, { returnDocument: "after" }
  ).lean();
  if (!next) throw new BotError("ROUNDS_LEFT", "Review rounds abhi baqi hain, more_rounds ki zarurat nahi.");
  return next;
}
export const isExhausted = (team) => team.rounds_used >= team.rounds_allowed;
export const exhausted = (task, team) => new BotError("ROUNDS_EXHAUSTED",
  `TB-${task.number}: ${team.rounds_used} review rounds poore ho gaye aur masla baqi hai. Ab user faisla kare. Wo mazeed rounds ka saaf kahe to coder start_team ko more_rounds: true de.`);

export const summaryOf = (task, team) => ({ ...task.team, round: team.rounds_used, max_rounds: team.rounds_allowed });

// Commits of the tester that are not in `head` yet. null when the branch is unknown here.
export async function pendingTests(root, sub, head) {
  const tip = await branchTip(root, sub.branch);
  const r = tip && (await git(root, "rev-list", "--count", `${head}..${tip.commit}`));
  return r?.ok ? Number(r.out) : null;
}
export const testerIsDone = (sub) => (sub.checklist || []).every((i) => sub.checklist_done?.includes(i));

// A finding must point at a file that the commit, or the base it changes, really has.
async function checkFiles(root, base, commit, findings) {
  const files = [...new Set(findings.map((f) => f.file).filter(Boolean))];
  if (!files.length) return;
  const known = new Set();
  for (const tree of [commit, base].filter(Boolean)) {
    const r = await git(root, "ls-tree", "-r", "-z", "--name-only", "--full-tree", tree, "--", ...files);
    if (!r.ok) throw new BotError("GIT_FAILED", "Findings ki files check nahi ho sakin:\n" + r.out);
    r.out.split("\0").forEach((f) => known.add(f));
  }
  const missing = files.filter((f) => !known.has(f));
  if (missing.length) throw new BotError("FINDING_INVALID", `Ye files is commit mein nahi: ${missing.join(", ")}. Path repo ke root se do. Review save nahi hua.`);
}

function cleanReview({ summary, findings }) {
  const notes = new Set();
  const safe = (text) => {
    const r = sanitize(text, MAX_TEXT);
    if (!r.text) throw new BotError("REVIEW_INVALID", "Review ka text khali hai. Kuch save nahi hua.");
    r.notes.forEach((n) => notes.add(n));
    return r.text;
  };
  return {
    summary: safe(summary),
    findings: findings.map((f) => ({ ...(f.file && { file: f.file }), ...(f.line && { line: f.line }), severity: f.severity, text: safe(f.text) })),
    notes: [...notes],
  };
}

export const mergeBase = async (root, base, commit) => {
  const r = await git(root, "merge-base", `origin/${base}`, commit);
  return r.ok ? r.out : null;
};

export const countFindings = (findings) => {
  const n = (s) => findings.filter((f) => f.severity === s).length;
  return ["critical", "major", "minor"].filter(n).map((s) => `${n(s)} ${s}`).join(", ") || "koi finding nahi";
};
const sameContent = (a, b) => {
  const content = ({ summary, findings }) => JSON.stringify([summary, findings.map((f) => [f.file ?? null, f.line ?? null, f.severity, f.text])]);
  return content(a) === content(b);
};

// The review, the round count, the history and the Discord message are saved together. -> { review, team, blocked, repeated, notes }
export async function saveReview(repo, taskId, { agent, commit, verdict, ...input }, meta) {
  const { root } = repo;
  const wrong = contradiction({ verdict, findings: input.findings });
  if (wrong) throw new BotError("REVIEW_INVALID", `${wrong} Review save nahi hua.`);
  // finish_task reads the approval under the same lease.
  return withLease(Task, taskId, "finish", { wait: 20_000 }, async () => {
    const task = await findById(taskId);
    const team = await requireTeam(task);
    const me = team.members.find((m) => m.key === nameKey(agent));
    if (me?.role !== "reviewer") throw new BotError("NOT_REVIEWER", me ? `"${me.name}" is task par ${me.role} hai, review nahi de sakta.` : "Pehle join_team ko role: \"reviewer\" ke saath chalao, wo sahi commit bhi batata hai.");
    const { notes, ...content } = cleanReview(input);
    const last = await lastReview(taskId);
    // The answer to an earlier call got lost.
    const again = last && last.commit === commit && last.verdict === verdict;
    if (again && last.reviewer === me.name && sameContent(last, content)) return { review: last, team, blocked: task.status === "blocked" && isExhausted(team), repeated: true, notes };

    if (!isOpen(task)) throw new BotError("TASK_NOT_OPEN", `TB-${task.number} '${task.status}' hai, review nahi ho sakta.`);
    if (isExhausted(team)) throw exhausted(task, team);
    if (task.status === "blocked") throw new BotError("TASK_BLOCKED", `TB-${task.number} blocked hai. Rukawat khatam hone ke baad review do.`);
    const tip = await branchTip(root, task.branch);
    if (tip?.commit !== commit) throw new BotError("REVIEW_OUTDATED", `Branch ab ${tip?.commit ?? "maloom nahi kis commit"} par hai, ye review ${commit} ka hai. join_team dobara chalao aur naye commit ko dekho.`);
    if (again) throw new BotError("REVIEW_EXISTS", `Is commit par "${verdict}" pehle se likha hai. Naye commit ke baad agla review do.`);
    if ((last?.seq ?? 0) >= MAX_REVIEWS) throw new BotError("TOO_MANY_REVIEWS", `Is task par ${MAX_REVIEWS} reviews ho chuke hain. User se poocho.`);
    await checkFiles(root, await mergeBase(root, task.base, commit), commit, content.findings);

    const asks = verdict === "changes_requested";
    const used = team.rounds_used + (asks ? 1 : 0);
    const next = { ...team, rounds_used: used };
    const blocked = asks && isExhausted(next);
    const others = team.members.filter((m) => m.role !== "reviewer").flatMap((m) => m.sessions);
    const review = {
      ...content, project: task.project, task: taskId, seq: (last?.seq ?? 0) + 1, round: team.rounds_used + 1, commit, verdict,
      reviewer: me.name, client: me.client, session: meta.session, same_session: others.includes(meta.session),
    };
    const what = `Agent review ${review.round}/${team.rounds_allowed}: ${verdict} (${short(commit)}, ${me.name}), ${countFindings(content.findings)}`;
    const change = {
      set: { team: { round: used, max_rounds: team.rounds_allowed, verdict, commit } },
      note: `${blocked ? `Review rounds poore ho gaye (${used}), masla baqi hai. User faisla kare. ` : ""}${what}\n${content.summary}`,
      notify: {
        mention: blocked,
        embed: {
          title: `${blocked ? "⛔" : asks ? "🔁" : "✅"} Task #${task.issue} — Agent review: ${blocked ? "rounds khatam, aap ka faisla chahiye" : asks ? "changes requested" : "approved"}`,
          description: `${what}\n\n${escapeMd(content.summary)}`.slice(0, 2000),
          color: asks ? 0xe74c3c : 0x2ecc71,
        },
      },
      also: async (session) => {
        await TaskReview.create([review], { session });
        const r = await Team.updateOne({ _id: team._id, rounds_used: team.rounds_used, rounds_allowed: team.rounds_allowed }, { $set: { rounds_used: used } }, { session });
        if (!r.matchedCount) throw new BotError("STALE_TASK", "Team ka record is dauran badal gaya. Dobara try karo.");
      },
    };
    await (blocked ? transition(task, "blocked", change) : record(task, change));
    return { review, team: next, blocked, repeated: false, notes };
  });
}

// For finish_task, before anything runs. -> true when the project wants an approval
export async function reviewRequired(task, settings) {
  const { required } = reviewSettings(settings);
  const team = await Team.findOne({ tester_task: task._id }).lean();
  const main = team && (await findById(team.task));
  if (main?.active) throw new BotError("TEAM_TESTS", `TB-${task.number} team ki test branch hai, is ka apna PR nahi banta. Checklist update_task se mukammal karo; coder (TB-${main.number}) \`${task.branch}\` ko apni branch mein merge karega.`);
  return required;
}

// What GitHub has now; the folder can have moved on while the checks ran.
async function pushedHead(root, branch) {
  const pushed = await git(root, "rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`);
  return pushed.ok ? pushed.out : (await git(root, "rev-parse", "HEAD")).out;
}

// The state of the review for the commit that was just pushed. `set` goes on the task, `pr` in the pull request.
export async function reviewFor(root, task, required) {
  const team = await teamOf(task._id);
  if (!team && !required) return { ready: true, pr: "", set: {} };
  const head = await pushedHead(root, task.branch);
  const last = await lastReview(task._id);
  const state = reviewState(last, head);
  const by = last && `by "${last.reviewer}" (round ${last.round})`;
  const text = {
    approved: () => `✅ Approved at \`${short(head)}\` ${by}.`,
    none: () => `⚠️ Not approved: no agent review has been recorded for \`${short(head)}\`.`,
    stale: () => `⚠️ Not approved: the last agent review ${by} covers \`${short(last.commit)}\`, but the pull request is at \`${short(head)}\`.`,
    changes_requested: () => `⚠️ Not approved: changes were requested at \`${short(head)}\` ${by}.`,
  }[state]();
  return {
    ready: !required || state === "approved",
    pr: `\n\n## Agent review\n${text}\nThis is a review by a coding agent under a self-declared name. It does not replace a human review.`,
    set: last && task.team ? { "team.pushed": last.commit === head, "team.stale": last.commit !== head } : {},
  };
}
export const REVIEW_MISSING = `\nPR draft hai kyunke ${CONFIG_FILE} mein require_review on hai aur is commit ka approval nahi. ` +
  "Doosra agent join_team (role: reviewer) aur submit_review chalaye (team na ho to pehle start_team), phir finish_task dobara. Khud apna kaam approve mat karo.";

// The tests came in with the coder's branch, so the tester's task ends with the same pull request.
// Everything else is done by now: a problem here is a note for the agent.
export async function handInTests(root, task, url, { draft }) {
  const sub = await teamOf(task._id).then((t) => t?.tester_task && findById(t.tester_task));
  if (!sub?.active) return [];
  const label = `Tester TB-${sub.number}`;
  try {
    const pending = await pendingTests(root, sub, await pushedHead(root, task.branch));
    if (pending === null) return [`${label} ki branch yahan nahi mili`];
    if (pending) return [`⚠️ ${label} ke ${pending} commit is PR mein nahi: git merge ${sub.branch}`];
    if (!testerIsDone(sub)) return [`${label} ka kaam abhi mukammal nahi likha gaya (checklist baqi hai)`];
    if (draft || sub.pr_url === url) return [];
    const notes = (await closeWithPr(root, url, sub.issue)) ? [] : [`PR mein "Closes #${sub.issue}" nahi likha ja saka: merge ke baad user issue #${sub.issue} khud band kare`];
    const change = { set: { pr_url: url, pr_draft: false, pr_state: "OPEN" }, note: `Tests TB-${task.number} ke PR mein shamil: ${url}` };
    await (sub.status === "review" ? record(sub, change) : transition(sub, "review", change));
    return [...notes, `${label} ke tests isi PR mein hain`];
  } catch (e) {
    return [`${label} ka record update nahi hua: ${e.message}`];
  }
}

async function closeWithPr(root, url, issue) {
  const r = await ghRetry(root, "pr", "view", url, "--json", "body");
  if (!r.ok) return false;
  const { body = "" } = JSON.parse(r.out);
  if (new RegExp(`^Closes #${issue}\\b`, "m").test(body)) return true;
  return (await withBodyFile(`Closes #${issue}\n${body}`, (f) => gh(root, "pr", "edit", url, "--body-file", f))).ok;
}
