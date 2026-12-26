// Pure rules of the project's lessons: when two are the same, and which ones fit a task. No database, no git.
import { createHash } from "node:crypto";
import { titleKey } from "../util.js";

// Where the evidence comes from. "agent" = an agent wrote it down itself.
export const LESSON_KINDS = ["check", "bug", "blocker", "review", "agent"];
export const LESSON_STATUSES = ["active", "archived"];

export const MAX_LESSON = 800; // characters
export const MIN_WORDS = 3; // "done" or "fixed it" teaches nobody anything
export const MAX_NOTE = 300;
export const MAX_FILES = 20;
export const MAX_ACTIVE = 500; // per project; this is also what one ranking reads
export const MAX_PER_TASK = 20; // lessons one task can teach by itself, and again as many written by agents
export const MAX_HISTORY = 20;
export const MAX_SHOWN = 5;
const MAX_WORDS = 60;
const MAX_QUERY = 20_000; // characters of a task that are compared
const OFTEN = 3; // seen in this many tasks: worth showing without any other match

// Same words in the same order. Not "similar": "cache it" and "do not cache it" are similar too.
export const lessonKey = (text) =>
  createHash("sha256").update(titleKey(text).replace(/["'`]/g, "").replace(/[.,;:!?]+(?=\s|$)/g, "")).digest("hex");

const COMMON = new Set(`the and for with that this from was were not are has have had when then after before only into its but
all can now out use using used add new make made get set per via problem solution cause fix fixed task tests code file files
hai hain nahi aur mein par kar karo karna kiya kya jo koi bhi tha thi thay phir warna liye wala wali raha rahi gaya gayi hota hoti apne apna yeh woh`.split(/\s+/));

export const wordsIn = (text, max = MAX_WORDS) =>
  [...new Set(titleKey(text).split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2 && !COMMON.has(w)))].slice(0, max);

const slash = (file) => file.replace(/\\/g, "/").replace(/^\.\//, "");
export const folderOf = (file) => file.split("/").slice(0, -1).join("/");

// File names somebody mentioned: "src/cart.js", "cart.js".
export const filesIn = (text) =>
  [...new Set(text.slice(0, MAX_QUERY).split(/[\s"'`,;()<>[\]]+/).map((t) => slash(t.replace(/[.:!?]+$/, ""))).filter((t) => t.length <= 200 && /^[\w@.-][\w@./-]*\.[a-z]\w{0,7}$/i.test(t)))];

// The folder most of the files are in, at most three levels deep. "" = the project's own root.
export function areaOf(files) {
  const count = new Map();
  for (const f of files) {
    const folder = folderOf(f).split("/").slice(0, 3).join("/");
    count.set(folder, (count.get(folder) || 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? "";
}

export function queryFor(task, files = []) {
  const text = [task.title, ...(task.labels || []), ...(task.checklist || []), task.description].filter(Boolean).join("\n").slice(0, MAX_QUERY);
  return { kind: task.kind, words: wordsIn(text, 300), files: [...new Set([...files.map(slash), ...filesIn(text)])] };
}

// Best match first. A rare word counts more than one that is in every lesson.
export function rank(lessons, query, limit = MAX_SHOWN) {
  const known = new Map();
  for (const l of lessons) for (const w of l.words) known.set(w, (known.get(w) || 0) + 1);
  const words = new Set(query.words);
  const folders = new Set(query.files.map(folderOf).filter(Boolean));
  const sameFile = (file) => query.files.some((f) => f === file || (!f.includes("/") && file.endsWith(`/${f}`)));

  const score = (l) => {
    const shared = l.words.filter((w) => words.has(w));
    const files = l.files.filter(sameFile).length;
    const near = l.files.some((f) => folders.has(folderOf(f)));
    const matches = files || near || shared.length >= 2;
    if (!matches && l.repeats < OFTEN) return 0;
    // One that fits this task always comes before one that is only seen often.
    return (matches ? 10 : 0) + shared.reduce((sum, w) => sum + Math.log(1 + lessons.length / known.get(w)), 0)
      + 4 * Math.min(files, 3) + (near ? 2 : 0) + (l.task_kinds.includes(query.kind) ? 1 : 0) + Math.min(Math.log2(Math.max(1, l.repeats)), 3);
  };
  return lessons.map((l) => [score(l), l]).filter(([s]) => s > 0)
    .sort(([a, x], [b, y]) => b - a || y.repeats - x.repeats || y.last_seen_at - x.last_seen_at || x.number - y.number)
    .slice(0, limit).map(([, l]) => l);
}
