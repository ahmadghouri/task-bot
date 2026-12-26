// Looks at the workflows a project already has. They are only read: the bot never changes one.
// This is a reader of common patterns, not a YAML parser, so it only gives hints.
import fs from "node:fs";
import path from "node:path";

export const WORKFLOWS = ".github/workflows";
const MAX_BYTES = 200_000;
const MAX_FILES = 30;

const FULL_SHA = /^[0-9a-f]{40}$/;

function describe(name, raw) {
  const text = raw.replace(/^\s*#.*$/gm, "").replace(/\s#.*$/gm, "");
  const on = text.match(/^["']?on["']?\s*:[ \t]*([^\n]*)\n?((?:[ \t]+[^\n]*\n?|\s*\n)*)/m);
  const inline = on?.[1] || "";
  const block = on?.[2] || "";
  const has = (event) => new RegExp(`(^|[\\s,\\[{"'])${event}(?=[\\s,\\]}:"']|$)`).test(inline) || new RegExp(`^\\s+(?:-\\s*)?["']?${event}["']?\\s*(?::|$)`, "m").test(block);
  const push = has("push") && !/^\s+(?:branches|tags)(?:-ignore)?\s*:/m.test(block);
  const uses = [...text.matchAll(/^\s*(?:-\s*)?uses\s*:\s*["']?([^\s"']+)/gm)].map((m) => m[1]).filter((u) => !u.startsWith("./") && !u.startsWith("docker://"));
  const hints = [];
  if (has("pull_request_target")) hints.push("pull_request_target istemal karta hai: bahar ke PR ka code secrets ke saath chal sakta hai. Zaroor dekhein.");
  if (!/^\s*permissions\s*:/m.test(text)) hints.push("permissions likhi nahi: token ko zaroorat se zyada ijazat mil sakti hai.");
  if (uses.some((u) => !FULL_SHA.test(u.split("@")[1] || ""))) hints.push("actions commit SHA par pin nahi.");
  if (!/^\s*timeout-minutes\s*:/m.test(text)) hints.push("timeout-minutes nahi: atka hua job 6 ghante tak chal sakta hai.");
  if (/^\s+paths(?:-ignore)?\s*:/m.test(block)) hints.push("paths filter hai: kuch PRs par ye bilkul nahi chalega, aur tab CI ka nateeja nahi aayega.");
  return { file: `${WORKFLOWS}/${name}`, checksPullRequests: has("pull_request") || push, hints };
}

export function existingWorkflows(root) {
  const dir = path.join(root, WORKFLOWS);
  let names;
  try {
    names = fs.readdirSync(dir).filter((f) => /\.ya?ml$/i.test(f)).sort().slice(0, MAX_FILES);
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
  return names.map((name) => {
    const file = path.join(dir, name);
    return fs.statSync(file).size > MAX_BYTES ? { file: `${WORKFLOWS}/${name}`, checksPullRequests: true, hints: ["file bohat bari hai, parhi nahi gayi."] } : describe(name, fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n"));
  });
}
