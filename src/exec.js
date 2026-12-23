import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sleep } from "./util.js";

const execFileP = promisify(execFile);

export async function run(cmd, args, { cwd, timeout = 60_000 } = {}) {
  try {
    const { stdout } = await execFileP(cmd, args, {
      cwd,
      timeout,
      windowsHide: true,
      maxBuffer: 10 * 1024 * 1024,
      // a prompt can never be answered here, it would only hang the tool
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" },
    });
    return { ok: true, code: 0, out: stdout.trim() };
  } catch (e) {
    const why = e.killed ? `timed out after ${timeout / 1000}s` : e.stderr || e.message || "";
    return { ok: false, code: e.code, out: `${e.stdout || ""}\n${why}`.trim() };
  }
}

export const git = (dir, ...args) => run("git", ["-C", dir, ...args]);
export const gh = (dir, ...args) => run("gh", args, { cwd: dir });

const TRANSIENT = /timeout|timed out|connection|network|could not resolve|rate limit|\b50[234]\b/i;

// Only for calls that are safe to repeat. Never use it for "create".
export async function ghRetry(dir, ...args) {
  const first = await gh(dir, ...args);
  if (first.ok || !TRANSIENT.test(first.out)) return first;
  await sleep(1500);
  return gh(dir, ...args);
}

// Bodies go through a private temp file: no command-line length limit, no clash between agents.
export async function withBodyFile(body, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "taskbot-"));
  try {
    const file = path.join(dir, "body.md");
    fs.writeFileSync(file, body);
    return await fn(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const KEEP = 200_000;

// Runs the project's test command. stdin is closed because ours is the MCP channel.
export function runShell(command, cwd, timeout = 10 * 60_000) {
  return new Promise((resolve) => {
    const started = Date.now();
    let out = "";
    let timedOut = false;
    const child = spawn(command, {
      cwd,
      shell: true,
      windowsHide: true,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
      env: { CI: "true", ...process.env },
    });
    const add = (d) => { out = (out + d).slice(-KEEP); };
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    const timer = setTimeout(() => {
      timedOut = true;
      if (process.platform === "win32") {
        execFile("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true }, () => {});
      } else {
        try { process.kill(-child.pid, "SIGKILL"); } catch {}
      }
    }, timeout);
    const done = (code, extra = "") => {
      clearTimeout(timer);
      resolve({ ok: code === 0 && !timedOut, code, timedOut, ms: Date.now() - started, out: (out + extra).trim() });
    };
    child.on("error", (e) => done(-1, e.message));
    child.on("close", (code) => done(code));
  });
}
