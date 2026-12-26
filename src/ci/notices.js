// Discord messages about CI. Only sent in projects that set require_ci.
import { ciFields } from "../cards/task-card.js";

const notice = (task, title, description, color, ci) => ({
  mention: true,
  embed: { title: `${title.icon} Task #${task.issue} — ${title.text}`, description, color, fields: ciFields(ci) },
});

export const failedNotice = (task, ci) =>
  notice(task, { icon: "❌", text: "CI FAIL" }, "Abhi merge na karein. Agent se kahein: resume_task, phir ci_status dekh kar theek kare.", 0xe74c3c, ci);
export const passedNotice = (task, ci, url) =>
  notice(task, { icon: "✅", text: "CI pass, merge ke liye tayyar" }, `PR dekh kar merge karein: ${url}`, 0x2ecc71, ci);
