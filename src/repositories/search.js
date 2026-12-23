import { Task } from "../models/index.js";
import { titleKey } from "../util.js";

const FIELDS = "number title title_key status active issue issue_url branch pr_url agent";
const CANDIDATES = 200;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const wordsOf = (text) => [...new Set(titleKey(text).split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2))].slice(0, 6); // GitHub allows five ORs

// Titles that share at least half of the words, best match first.
export function rank(items, words, titleOf) {
  const score = (i) => { const t = titleKey(titleOf(i)); return words.filter((w) => t.includes(w)).length; };
  return items.map((i) => [score(i), i]).filter(([s]) => s > 0 && s >= words.length / 2).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
}

export async function searchTasks(project, words, limit) {
  if (!words.length) return [];
  const found = await Task.find({ project, title_key: new RegExp(words.map(escape).join("|")) }).select(FIELDS).sort({ active: -1, updated_at: -1 }).limit(CANDIDATES).lean();
  return rank(found, words, (t) => t.title).slice(0, limit);
}

export const tasksOf = (filter) => Task.find(filter).select(FIELDS).sort({ active: -1, created_at: -1 }).limit(5).lean();
