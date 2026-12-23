import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();

// A throwaway repo with a local bare "origin".
export function makeRepo(t, over = {}) {
  const box = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "taskbot-test-")));
  const dir = path.join(box, "work");
  const base = over.base || "main";
  execFileSync("git", ["init", "-q", "--bare", "-b", base, path.join(box, "origin.git")]);
  execFileSync("git", ["init", "-q", "-b", base, dir]);
  for (const [k, v] of [["user.email", "t@example.com"], ["user.name", "t"], ["core.autocrlf", "false"], ["commit.gpgsign", "false"]]) git(dir, "config", k, v);
  fs.writeFileSync(path.join(dir, "a.txt"), "a");
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "init");
  git(dir, "remote", "add", "origin", path.join(box, "origin.git"));
  git(dir, "push", "-q", "-u", "origin", base);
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
    state: path.join(dir, ".git", "taskbot-state.json"),
    db: read,
    edit: (fn) => { const d = read(); fn(d); write(d); },
    tasks: () => JSON.parse(fs.readFileSync(x.state, "utf8")),
    commit: (name = "f" + Math.random()) => { fs.writeFileSync(path.join(dir, name), "x"); git(dir, "add", "-A"); git(dir, "commit", "-qm", name); },
    configure: (cfg) => { fs.appendFileSync(path.join(dir, ".git", "info", "exclude"), "/.taskbot.json\n"); fs.writeFileSync(path.join(dir, ".taskbot.json"), JSON.stringify(cfg)); },
    server: async () => {
      const client = new Client({ name: "test", version: "1" });
      const mock = new URL("./mock.mjs", import.meta.url).href;
      await client.connect(new StdioClientTransport({
        command: process.execPath,
        args: ["--import", mock, path.join(BOT, "index.js")],
        env: { ...process.env, FAKE_DB: file, DISCORD_WEBHOOK_URL: "http://discord.invalid/hook", ...over.env },
      }));
      servers.push(client);
      const call = async (name, args = {}) => {
        const r = await client.callTool({ name, arguments: { project_dir: dir, ...args } });
        return { text: r.content[0].text, code: r.content[0].text.match(/^❌ \[(\w+)\]/)?.[1], isError: Boolean(r.isError) };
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
