// Pictures an agent took of its work. Always to the Discord ticket; into the pull request only when that keeps them private.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BotError } from "./errors.js";
import { gh, withBodyFile } from "./exec.js";
import { isInside } from "./git/worktrees.js";

export const MAX_SHOTS = 6;
const MAX_FILE = 5 * 1024 * 1024;
const MAX_TOTAL = 9 * 1024 * 1024; // Discord takes 10 MB per message
const BRANCH = "task-bot-screenshots"; // has no history in common with the code and is never merged

const TYPES = [
  ["png", (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))],
  ["jpg", (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))],
  ["webp", (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP"],
];
const invalid = (why) => new BotError("SCREENSHOT_INVALID", why);

// Read and checked before anything is published. Only pictures from the project or the temp folder.
export function readShots(list = [], root) {
  const allowed = [root, os.tmpdir()].map((d) => fs.realpathSync.native(d));
  let total = 0;
  return list.map(({ file, caption }, i) => {
    const full = path.resolve(root, file);
    if (!fs.statSync(full, { throwIfNoEntry: false })?.isFile()) throw invalid(`Tasveer nahi mili: ${file}`);
    const real = fs.realpathSync.native(full);
    if (!allowed.some((d) => isInside(real, d))) throw invalid(`Tasveer project ya temp folder mein honi chahiye: ${file}`);
    const { size } = fs.statSync(real);
    if (size > MAX_FILE || (total += size) > MAX_TOTAL) throw invalid("Tasveerein bohat bari hain: ek 5 MB, sab mila kar 9 MB tak.");
    const data = fs.readFileSync(real);
    const type = TYPES.find(([, test]) => test(data))?.[0];
    if (!type) throw invalid(`Ye PNG, JPG ya WebP tasveer nahi: ${file}`);
    return { path: real, name: `${i + 1}.${type}`, caption: caption.replace(/[\r\n[\]()|<>`]/g, " ").trim(), data };
  });
}

async function api(root, method, url, body) {
  const r = await withBodyFile(JSON.stringify(body ?? {}), (f) => gh(root, "api", "--method", method, url, ...(body ? ["--input", f] : [])));
  if (!r.ok) throw Object.assign(new Error(r.out), { missing: /HTTP 404/.test(r.out) });
  return JSON.parse(r.out || "{}");
}

async function ensureBranch(root, repo) {
  try {
    await api(root, "GET", `repos/${repo}/git/ref/heads/${BRANCH}`);
  } catch (e) {
    if (!e.missing) throw e;
    const tree = await api(root, "POST", `repos/${repo}/git/trees`, { tree: [{ path: "README.md", mode: "100644", type: "blob", content: "Screenshots for pull requests. Not part of the code, never merged.\n" }] });
    const commit = await api(root, "POST", `repos/${repo}/git/commits`, { message: "Screenshots for pull requests", tree: tree.sha, parents: [] });
    await api(root, "POST", `repos/${repo}/git/refs`, { ref: `refs/heads/${BRANCH}`, sha: commit.sha });
  }
}

// -> { markdown, note }. The pull request matters more than its pictures, so a problem here is only reported.
export async function forPullRequest(root, task, shots, { allowPublic }) {
  if (!shots.length) return { markdown: "", note: "" };
  try {
    const seen = await gh(root, "repo", "view", "--json", "nameWithOwner,visibility");
    if (!seen.ok) throw new Error(seen.out);
    const { nameWithOwner: repo, visibility } = JSON.parse(seen.out);
    if (visibility === "PUBLIC" && !allowPublic) return { markdown: "", note: "repo public hai, is liye tasveerein sirf Discord par gayin, PR mein nahi" };
    await ensureBranch(root, repo);
    const lines = [];
    for (const s of shots) {
      const file = `task-${task.issue}/${randomUUID().slice(0, 8)}-${s.name}`;
      await api(root, "PUT", `repos/${repo}/contents/${file}`, { message: `Screenshot for #${task.issue}`, branch: BRANCH, content: s.data.toString("base64") });
      lines.push(`**${s.caption}**\n\n![${s.caption}](https://github.com/${repo}/blob/${BRANCH}/${file}?raw=true)`);
    }
    return { markdown: `## Screenshots\n\n${lines.join("\n\n")}`, note: "" };
  } catch (e) {
    return { markdown: "", note: `tasveerein PR mein nahi lagin (${e.message.split("\n")[0].slice(0, 200)})` };
  }
}
