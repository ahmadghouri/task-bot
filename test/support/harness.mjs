import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import { fileURLToPath } from "node:url";
import { closeDb, connectDb } from "../../src/db/connection.js";
import { NotificationJob, Task } from "../../src/models/index.js";

export const BOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();

// One database per test file on the private test server; projects keep the tests apart.
if (!process.env.TEST_MONGO) throw new Error("Tests ko npm test se chalao");
process.env.MONGO_URI = `${process.env.TEST_MONGO}/tb_${process.pid}?replicaSet=test`;
process.env.TASKBOT_WORKER_SECONDS = "0";
// Tests of one file share a database but not their fake GitHub, so a worker may only do these jobs where they are tested.
Object.assign(process.env, { TASKBOT_POLL_SECONDS: "0", TASKBOT_REMIND_HOURS: "0", TASKBOT_SUMMARY_HOUR: "off" });
process.env.TASKBOT_ENV_FILE = path.join(os.tmpdir(), `taskbot-no-env-${process.pid}`, ".env"); // the real .env stays out of tests
process.env.DISCORD_WEBHOOK_URL = "http://discord.invalid/hook";
export const db = connectDb;
after(closeDb);

// Building a repo takes a dozen git processes, so each base branch is built once and copied.
const templates = new Map();
after(() => templates.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const tmpDir = (name) => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), name)));

function template(base) {
  if (templates.has(base)) return templates.get(base);
  const box = tmpDir("taskbot-tpl-");
  const dir = path.join(box, "work");
  execFileSync("git", ["init", "-q", "--bare", "-b", base, path.join(box, "origin.git")]);
  execFileSync("git", ["init", "-q", "-b", base, dir]);
  for (const [k, v] of [["user.email", "t@example.com"], ["user.name", "t"], ["core.autocrlf", "false"], ["commit.gpgsign", "false"]]) git(dir, "config", k, v);
  fs.writeFileSync(path.join(dir, "a.txt"), "a");
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "init");
  git(dir, "remote", "add", "origin", path.join(box, "origin.git"));
  git(dir, "push", "-q", "-u", "origin", base);
  templates.set(base, box);
  return box;
}

// A throwaway repo with a local bare "origin".
export function makeRepo(t, over = {}) {
  const box = tmpDir("taskbot-test-");
  const dir = path.join(box, "work");
  const base = over.base || "main";
  fs.cpSync(template(base), box, { recursive: true });
  git(dir, "remote", "set-url", "origin", path.join(box, "origin.git"));
  const file = path.join(box, "db.json");
  const read = () => JSON.parse(fs.readFileSync(file, "utf8"));
  const write = (d) => fs.writeFileSync(file, JSON.stringify(d));
  write({ issues: [], prs: [], comments: [], discord: { sent: [] }, fail: {}, ...over, base });
  const servers = [];
  t.after(async () => {
    for (const s of servers) await s.close();
    fs.rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const x = {
    box, dir,
    legacy: path.join(dir, ".git", "taskbot-state.json"),
    db: read,
    edit: (fn) => { const d = read(); fn(d); write(d); },
    tasks: async () => { await db(); return Task.find({ worktree: fs.realpathSync.native(dir).replace(/\\/g, "/") }).sort({ number: 1 }).lean(); },
    queued: async () => NotificationJob.countDocuments({ status: "pending", kind: { $ne: "card" }, task: { $in: (await x.tasks()).map((t) => t._id) } }),
    commit: (name = "f" + Math.random()) => { fs.writeFileSync(path.join(dir, name), "x"); git(dir, "add", "-A"); git(dir, "commit", "-qm", name); },
    configure: (cfg) => { fs.appendFileSync(path.join(dir, ".git", "info", "exclude"), "/.taskbot.json\n"); fs.writeFileSync(path.join(dir, ".taskbot.json"), JSON.stringify(cfg)); },
    server: async (env = {}, cwd, name = "test") => {
      const client = new Client({ name, version: "1" });
      const mock = new URL("./mock.mjs", import.meta.url).href;
      await client.connect(new StdioClientTransport({
        cwd,
        command: process.execPath,
        args: ["--import", mock, path.join(BOT, "index.js")],
        env: { ...process.env, FAKE_DB: file, ...over.env, ...env },
      }));
      servers.push(client);
      const call = async (name, args = {}) => {
        const r = await client.callTool({ name, arguments: { project_dir: dir, ...args } });
        return { text: r.content[0].text, code: r.content[0].text.match(/^❌ \[(\w+)\]/)?.[1], isError: Boolean(r.isError), data: r.structuredContent };
      };
      return { client, call, start: (title = "Add login", more = {}) => call("start_task", { title, description: "desc", checklist: ["one", "two"], ...more }) };
    },
  };
  return x;
}

export function hook(cwd, tool_name, tool_input) {
  const r = spawnSync(process.execPath, [path.join(BOT, "hook-block-main.js")], { input: JSON.stringify({ tool_name, cwd, tool_input }) });
  return { blocked: r.status === 2, status: r.status, message: r.stderr.toString() };
}
