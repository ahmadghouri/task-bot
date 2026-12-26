// One Discord message about the errors that got no ticket, instead of one per error.
import { send, webhookOf } from "../discord.js";
import { Incident, IncidentState, Project } from "../models/index.js";
import { redact } from "../redact.js";
import { escapeMd } from "../reports/text.js";
import { incidentTitle } from "./tickets.js";

const COLLECT = 10 * 60_000; // so the message covers the whole burst
const AGAIN = 60 * 60_000;
const SHOWN = 5;

export async function sendSummaries(now = new Date()) {
  const due = { held_since: { $lte: new Date(now - COLLECT) }, $or: [{ summary_at: { $exists: false } }, { summary_at: { $lte: new Date(now - AGAIN) } }] };
  for (const { _id } of await IncidentState.find(due).select("_id").limit(50).lean()) {
    // Whoever takes it first sends it. -> the state before
    const state = await IncidentState.findOneAndUpdate({ _id, ...due }, { $set: { summary_at: now, dropped: 0 }, $unset: { held_since: 1 } }, { returnDocument: "before" }).lean();
    if (!state) continue;
    const project = await Project.findById(state.project).select("name").lean();
    const hook = project && webhookOf(project.name);
    if (!hook) continue;
    const held = { project: state.project, held_at: { $gte: state.held_since } };
    const [total, top] = await Promise.all([Incident.countDocuments(held), Incident.find(held).sort({ count: -1 }).limit(SHOWN).lean()]);
    if (!total && !state.dropped) continue;
    const r = await send(hook, {}, {
      mention: true,
      threadName: `Incidents: ${project.name}`,
      embed: {
        title: `🚨 ${project.name}: ${total} nayi errors ka ticket nahi bana`,
        description: redact([
          "Tickets ki had poori ho gayi, is liye ye errors sirf dashboard → Incidents mein hain. Jo dobara aaye gi us ka ticket jagah hone par khud banega.",
          "", ...top.map((i) => `• ${escapeMd(incidentTitle(i))} (${i.count}×)`), ...(total > SHOWN ? [`... aur ${total - SHOWN}`] : []),
          ...(state.dropped ? [`\n${state.dropped} reports save bhi nahi huin: is project ki incidents ki had poori hai.`] : []),
        ].join("\n")).slice(0, 3900),
        color: 0xe74c3c,
      },
    });
    // Tried again in ten minutes.
    if (r.retryLater) await IncidentState.updateOne({ _id, summary_at: now }, { $set: { held_since: state.held_since, summary_at: new Date(now - AGAIN + COLLECT) }, $inc: { dropped: state.dropped } });
  }
}
