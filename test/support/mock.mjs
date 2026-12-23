// Preloaded into the real server: replaces `gh` and Discord with a JSON file. No network, no accounts.
import cp from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { promisify } from "node:util";

const FILE = process.env.FAKE_DB;
const read = () => JSON.parse(fs.readFileSync(FILE, "utf8"));
const write = (d) => fs.writeFileSync(FILE, JSON.stringify(d));
const fail = (m) => { throw Object.assign(new Error(m), { stderr: m, code: 1 }); };

async function fakeGh(a, { cwd } = {}) {
  await new Promise((r) => setTimeout(r, 15));
  const d = read();
  const opt = (n) => a[a.indexOf(n) + 1];
  const body = () => fs.readFileSync(opt("--body-file"), "utf8");
  const cmd = `${a[0]} ${a[1]}`;
  if (d.fail?.[cmd]) fail(d.fail[cmd]);
  if (!cwd && !a.includes("--repo")) fail("not a git repository");
  const issue = d.issues.find((i) => String(i.number) === a[2]);
  const pr = d.prs.find((p) => p.url === a[2]);
  switch (cmd) {
    case "repo view": return a.includes("name") ? "demo" : d.base;
    case "label create": return "";
    case "issue list": return JSON.stringify(d.issues.filter((i) => i.state === "OPEN" || opt("--state") === "all"));
    case "issue create": {
      const number = d.issues.length + 1;
      const url = `https://github.com/x/demo/issues/${number}`;
      d.issues.push({ number, title: opt("--title"), body: body(), state: "OPEN", url, createdAt: "2026-01-01T00:00:00Z" });
      write(d);
      if (d.hangAfterCreate) await new Promise((r) => setTimeout(r, 60_000)); // the agent dies here
      return url;
    }
    case "issue edit":
      if (a.includes("--body-file")) { issue.body = body(); write(d); }
      return "";
    case "issue comment": case "pr comment": d.comments.push(body()); write(d); return "";
    case "issue view": if (a.includes(".state")) return issue.state;
      return a.includes(".body") ? issue.body : JSON.stringify(issue);
    case "pr list": return JSON.stringify(d.prs.filter((p) => p.head === opt("--head") && (opt("--state") === "all" || p.state === "OPEN")));
    case "pr create": {
      const url = `https://github.com/x/demo/pull/${100 + d.prs.length}`;
      d.prs.push({ url, head: opt("--head"), base: opt("--base"), body: body(), isDraft: a.includes("--draft"), state: "OPEN" });
      write(d);
      return url;
    }
    case "pr ready": pr.isDraft = a.includes("--undo"); write(d); return "";
    case "pr view": return a.includes(".state") ? pr.state : JSON.stringify(pr);
  }
  fail("unmocked gh " + a.join(" "));
}

const original = cp.execFile;
const real = promisify(original);
function execFile(...args) {
  if (args[0] === "gh") throw new Error("gh must go through the mock");
  return original.apply(this, args);
}
execFile[promisify.custom] = async (c, a, o) => (c === "gh" ? { stdout: await fakeGh(a, o), stderr: "" } : real(c, a, o));
cp.execFile = execFile;
syncBuiltinESMExports();

// Discord. Set discord.status to break everything, discord.gone when the ticket message was deleted.
globalThis.fetch = async (url, o) => {
  const d = read();
  const b = JSON.parse(o.body);
  const thread = new URL(url).searchParams.get("thread_id");
  if (d.discord.status) return Response.json({}, { status: d.discord.status });
  if (o.method === "PATCH") {
    if (d.discord.gone) return Response.json({ code: 10008 }, { status: 404 });
    (d.discord.edits ||= []).push({ ...b, id: new URL(url).pathname.split("/").pop(), thread });
    write(d);
    return Response.json({});
  }
  if (d.discord.text && b.thread_name) return Response.json({ code: 220003 }, { status: 400 });
  if (!d.discord.text && !b.thread_name && !thread) return Response.json({ code: 220001 }, { status: 400 });
  d.discord.sent.push({ ...b, thread, hook: new URL(url).pathname });
  write(d);
  return Response.json({ id: "M" + d.discord.sent.length, channel_id: thread || "T" + d.discord.sent.length });
};
