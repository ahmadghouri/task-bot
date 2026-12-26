// What the bot does by itself while one of its processes is open.
import { redact } from "../redact.js";
import { learnFromMerged } from "../services/learn.js";
import { pollGitHub } from "../services/poll.js";
import { remindWaiting } from "../services/reminders.js";
import { morningSummary } from "../services/summary.js";

// A problem in one job must not hold up the others or the Discord queue.
const safely = (name, job) => async () => {
  try {
    await job();
  } catch (e) {
    console.error(`[task-bot] ${name}: ${redact(e.message)}`);
  }
};

// The poll goes first, so nobody is reminded of work that was just merged.
export const JOBS = [safely("GitHub check", () => pollGitHub()), safely("reminders", () => remindWaiting()), safely("summary", () => morningSummary()), safely("lessons", () => learnFromMerged())];
