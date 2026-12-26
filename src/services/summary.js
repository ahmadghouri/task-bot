// One message per channel each morning: what happened yesterday and what waits for the user today.
import { connectDb } from "../db/connection.js";
import { send, webhookOf } from "../discord.js";
import { setting } from "../env.js";
import { Project, Task } from "../models/index.js";
import { redact } from "../redact.js";
import { addDays, dateIn, hourIn, periodFor, reportZone } from "../reports/period.js";
import { clean, escapeMd, link } from "../reports/text.js";
import { nextStep } from "./reminders.js";

const RETRY = 10 * 60_000;
const LATEST = 21; // a PC that is switched on at night does not get "good morning"
const NEEDS_USER = ["review", "blocked", "testing_failed"];
const MAX_LINES = 8;

export const summaryHour = () => {
  const text = setting("TASKBOT_SUMMARY_HOUR").trim().toLowerCase();
  if (text === "") return 9;
  const hour = Number(text);
  return Number.isInteger(hour) && hour >= 0 && hour < LATEST ? hour : null; // "off" and anything unclear: no summary
};

const line = (t, note) => `• ${link(`#${t.issue ?? "?"}`, t.pr_url || t.issue_url) || `#${t.issue ?? "?"}`} ${escapeMd(clean(t.title, 90))}${note ? `\n  👉 ${note}` : ""}`;
const list = (title, tasks, note) => (tasks.length
  ? [`**${title}**`, ...tasks.slice(0, MAX_LINES).map((t) => line(t, note?.(t))), ...(tasks.length > MAX_LINES ? [`... aur ${tasks.length - MAX_LINES}`] : []), ""] : []);

async function sectionOf(project, { start, end }) {
  const [open, merged] = await Promise.all([
    Task.find({ project: project._id, active: true, status: { $ne: "planning" } }).sort({ updated_at: 1 }).limit(200).lean(),
    Task.find({ project: project._id, merged_at: { $gte: start, $lt: end } }).sort({ merged_at: 1 }).limit(100).lean(),
  ]);
  const of = (test) => open.filter(test);
  const yours = of((t) => NEEDS_USER.includes(t.status));
  const lines = [
    ...list("Aap ka intezar", yours, (t) => nextStep(t, project)),
    ...list("Kal merge hue", merged),
    ...list("Agents ke paas", of((t) => ["in_progress", "testing"].includes(t.status))),
    ...list("Line mein", of((t) => t.status === "backlog")),
  ];
  return { yours: yours.length, text: lines.length ? [`__${escapeMd(clean(project.name, 100))}__`, ...lines].join("\n") : "" };
}

let blockedUntil = 0;
export async function morningSummary(now = new Date()) {
  const hour = summaryHour();
  if (hour === null || now < blockedUntil) return;
  const zone = reportZone();
  const at = hourIn(zone, now);
  if (at < hour || at >= LATEST) return;
  await connectDb();
  const today = dateIn(zone, now);
  const channels = new Map();
  for (const p of await Project.find({ summary_day: { $ne: today } }).select("name ci_required").sort({ name: 1 }).lean()) {
    const hook = webhookOf(p.name);
    if (hook) channels.set(hook, [...(channels.get(hook) || []), p]);
  }
  const yesterday = periodFor("daily", { date: addDays(today, -1), zone, now });
  for (const [hook, projects] of channels) {
    // Several windows can be open: a project goes to whoever marks it first.
    const mine = [];
    for (const p of projects) if ((await Project.updateOne({ _id: p._id, summary_day: { $ne: today } }, { $set: { summary_day: today } }, { timestamps: false })).modifiedCount) mine.push(p);
    const parts = (await Promise.all(mine.map((p) => sectionOf(p, yesterday)))).filter((s) => s.text);
    if (!parts.length) continue;
    const yours = parts.reduce((n, s) => n + s.yours, 0);
    const text = redact(parts.map((s) => s.text).join("\n"));
    const r = await send(hook, {}, {
      mention: yours > 0,
      threadName: `Khulasa ${today}`,
      embed: {
        title: `☀️ Aaj ka khulasa — ${yours ? `${yours} kaam aap ka intezar kar ${yours === 1 ? "raha hai" : "rahe hain"}` : "aap ke zimme kuch nahi"}`,
        description: text.length > 3900 ? text.slice(0, text.lastIndexOf("\n", 3900)) + "\n..." : text,
        color: 0xf1c40f,
      },
    });
    if (!r.retryLater) continue;
    await Project.updateMany({ _id: { $in: mine.map((p) => p._id) }, summary_day: today }, { $unset: { summary_day: 1 } }, { timestamps: false });
    blockedUntil = +now + RETRY;
  }
}
