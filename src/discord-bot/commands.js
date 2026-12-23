// The slash commands: what Discord shows, and the text each one answers with. Knows nothing about discord.js.
import { BotError } from "../errors.js";
import { hasOwnWorktree } from "../git/worktrees.js";
import { collectReport } from "../reports/collect.js";
import { formatReport } from "../reports/format.js";
import { periodFor } from "../reports/period.js";
import { clean, escapeMd, link, prLink } from "../reports/text.js";
import { humanDuration } from "../util.js";
import { countByStatus, findByNumber, findProjects, pageOfTasks, whyBlocked } from "./queries.js";

const PAGE = 10;
const TEXT = 3, INTEGER = 4; // option types of the Discord API
const project = { type: TEXT, name: "project", description: "Sirf is project ka (naam)", max_length: 100 };
const page = { type: INTEGER, name: "page", description: "Safha number", min_value: 1, max_value: 1000 };
const date = { type: TEXT, name: "date", description: "YYYY-MM-DD (na do to aaj)", max_length: 10 };

const plain = (text, max) => escapeMd(clean(text, max));
const ago = (when) => humanDuration(Date.now() - when);

function describe(task, projects) {
  const name = projects.length > 1 ? `${plain(projects.find((p) => p._id.equals(task.project)).name, 40)} ` : "";
  const issue = task.issue ? ` ${link(`#${task.issue}`, task.issue_url) || `#${task.issue}`}` : "";
  return `- ${name}**TB-${task.number}**${issue} [${task.status}] ${plain(task.title, 100)}`;
}
const withPr = (task) => (task.pr_url ? ` ${prLink(task.pr_url)}` : "");

function paged(title, { tasks, total, pages }, wanted, none, lines) {
  if (!total) return none;
  if (!tasks.length) return `Safha ${wanted} nahi hai, kul ${pages} safhay hain.`;
  return [`**${title}** (${total})`, ...lines, ...(pages > 1 ? [`Safha ${wanted}/${pages}. Agla dekhne ke liye page: likhein.`] : [])].join("\n");
}

async function tasks({ project: name, page: n = 1 }) {
  const projects = await findProjects(name);
  const found = await pageOfTasks(projects, n, PAGE);
  return paged("Tasks", found, n, "Koi task record nahi.", found.tasks.map((t) => describe(t, projects) + withPr(t)));
}

async function status({ project: name }) {
  const { counts, queued } = await countByStatus(await findProjects(name));
  if (!counts.length) return "Koi project record nahi.";
  const busy = counts.filter((p) => p.statuses.length);
  const shown = busy.slice(0, 25);
  return [
    "**Chalte tasks**",
    ...shown.map((p) => `- ${plain(p.name, 60)}: ${p.statuses.map(([s, n]) => `${s} ${n}`).join(", ")}`),
    ...(busy.length > shown.length ? [`- ... aur ${busy.length - shown.length} projects`] : []),
    ...(counts.length > busy.length ? [`- ${counts.length - busy.length} project mein koi chalta task nahi`] : []),
    ...(queued ? [`⏳ ${queued} Discord message queue mein`] : []),
  ].join("\n");
}

async function blocked({ project: name, page: n = 1 }) {
  const projects = await findProjects(name);
  const found = await pageOfTasks(projects, n, PAGE, "blocked");
  const why = await whyBlocked(found.tasks);
  return paged("Blocked tasks", found, n, "Koi task blocked nahi.", found.tasks.map((t) => {
    const w = why.get(String(t._id));
    return `${describe(t, projects)}\n  Wajah: ${w?.reason ? escapeMd(w.reason) : "likhi nahi gayi"}${w ? ` (${ago(w.since)} se)` : ""}`;
  }));
}

async function review({ project: name, page: n = 1 }) {
  const projects = await findProjects(name);
  const found = await pageOfTasks(projects, n, PAGE, "review");
  return paged("Review ke intezar mein", found, n, "Koi PR review ke intezar mein nahi.", found.tasks.map((t) => describe(t, projects) + (withPr(t) || " (PR link nahi)")));
}

const report = (kind) => async ({ project: name, date: day }) => {
  const period = periodFor(kind, { date: day });
  return formatReport(await collectReport({ period, projects: name ? (await findProjects(name)).map((p) => p._id) : undefined }));
};

// Nothing can be started from Discord, so the answer is the sentence to give to an agent on the PC.
function instruction(task) {
  const branch = clean(task.branch, 200).replace(/`/g, "");
  switch (task.status) {
    case "completed": return "Ye task mukammal ho chuka hai. Naye kaam ke liye agent ko naya task dein.";
    case "merged": return "PR merge ho chuka hai, lekin issue abhi khula hai. Pehle issue dekhein.";
    case "backlog": case "planning": return `Task ka start adhoora hai. Agent ko bolein:\n\`\`\`\nstart_task isi title ke saath chalao: ${clean(task.title, 200).replace(/`/g, "")}\n\`\`\``;
    case "cancelled": return `Ye task band hai. Dobara kholna ho to agent ko bolein:\n\`\`\`\nresume_task chalao, branch: "${branch}", reopen: true\n\`\`\``;
    default: return `Agent ko bolein:\n\`\`\`\nresume_task chalao, branch: "${branch}"\n\`\`\``;
  }
}

async function resume({ task: number, project: name }) {
  const projects = await findProjects(name);
  const found = await findByNumber(projects, number);
  if (!found.length) throw new BotError("NO_TASK", `TB-${number} nahi mila.`);
  if (found.length > 1) {
    const names = found.map((t) => clean(projects.find((p) => p._id.equals(t.project)).name, 60));
    throw new BotError("PROJECT_NEEDED", `TB-${number} kai projects mein hai: ${names.join(", ")}. project: bhi likhein.`);
  }
  const [t] = found;
  const owner = projects.find((p) => p._id.equals(t.project));
  const why = t.status === "blocked" && (await whyBlocked([t])).get(String(t._id))?.reason;
  return [
    describe(t, [owner]) + withPr(t),
    `- Project: ${plain(owner.name, 100)}`,
    ...(t.branch ? [`- Branch: \`${clean(t.branch, 200).replace(/`/g, "")}\``] : []),
    ...(why ? [`- Rukawat: ${escapeMd(why)}`] : []),
    `- Aakhri tabdeeli: ${ago(t.updated_at)} pehle`,
    "",
    "⚠️ Discord se kuch resume nahi hua. Agent aap ke PC par hi chalta hai.",
    `Apne PC par project ke folder mein agent kholein${hasOwnWorktree(t) ? " (is task ka apna worktree folder hai, resume_task us ka pata batayega)" : ""}.`,
    instruction(t),
  ].join("\n");
}

export const commands = {
  tasks: { description: "Tasks ki list, chalte hue pehle", options: [project, page], run: tasks },
  status: { description: "Har project mein kitne task kis status mein hain", options: [project], run: status },
  blocked: { description: "Ruke hue tasks aur un ki wajah", options: [project, page], run: blocked },
  review: { description: "Review ke intezar mein PRs", options: [project, page], run: review },
  today: { description: "Aaj ki report (English)", options: [project, date], run: report("daily") },
  weekly: { description: "Is hafte ki report, somwar se itwar (English)", options: [project, date], run: report("weekly") },
  resume: { description: "Task ki haalat, aur agent ko PC par kya bolna hai", options: [{ type: INTEGER, name: "task", description: "Task number, e.g. TB-12 ke liye 12", required: true, min_value: 1 }, project], run: resume },
};

export const definitions = Object.entries(commands).map(([name, { description, options }]) => ({ name, description, options }));
