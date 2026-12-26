// Starts one agent process, enforces the time limit and stop, and ends its whole process tree.
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { BotError } from "../errors.js";
import { sleep } from "../util.js";
import { MAX_MINUTES } from "./config.js";
import { agentEnvironment, linkedWorktree } from "./environment.js";
import { collector, readResult, summarize } from "./output.js";

const WINDOWS = process.platform === "win32";
const system32 = (...p) => path.join(process.env.SystemRoot || "C:\\Windows", "System32", ...p);
const validPid = (pid) => Number.isInteger(pid) && pid > 4 && pid !== process.pid;

const quiet = (file, args, timeout) =>
  new Promise((resolve) => execFile(file, args, { windowsHide: true, timeout, maxBuffer: 20 * 1024 * 1024, env: agentEnvironment() }, (error, stdout) => resolve({ ok: !error, stdout })));

// Windows processes as [{ pid, parent, file, created }], or null when Windows did not answer.
export async function processes(filter) {
  const script = `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json -Compress @(Get-CimInstance Win32_Process ${filter ? `-Filter '${filter}'` : ""} | ForEach-Object { @{ pid=$_.ProcessId; parent=$_.ParentProcessId; file=$_.ExecutablePath; created=$(if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString('o') }) } })`;
  const r = await quiet(system32("WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", script], 60_000);
  if (!r.ok) return null;
  try {
    return [JSON.parse(r.stdout)].flat().map((p) => ({ ...p, created: p.created ? Date.parse(p.created) : null }));
  } catch {
    return null;
  }
}

export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code !== "ESRCH";
  }
}

// Ends a process with its children and grandchildren. True when the process is gone.
export async function killTree(pid) {
  if (!validPid(pid)) return false;
  if (WINDOWS) await quiet(system32("taskkill.exe"), ["/PID", String(pid), "/T", "/F"], 30_000);
  else {
    try {
      process.kill(-pid, "SIGKILL"); // runAgent makes the agent a group leader
    } catch {}
  }
  for (let i = 0; i < 20 && alive(pid); i++) await sleep(100);
  return !alive(pid);
}

// Is this PID still the process we started? PIDs are reused, so start time and program must match too.
// null = cannot tell; the caller must not kill it then.
export async function processMatches({ pid, startedAt, command }) {
  const started = new Date(startedAt ?? NaN).getTime();
  if (!validPid(pid) || !Number.isFinite(started) || !command) return null;
  if (!alive(pid)) return false;
  if (!WINDOWS) return null;
  const list = await processes(`ProcessId=${pid}`);
  if (!list) return null;
  if (!list.length) return false;
  const { file, created } = list[0];
  if (created === null) return null;
  // startedAt is taken just after the start, which can be slow on a busy PC
  if (created < started - 15_000 || created > started + 2000) return false;
  if (!file) return null;
  return path.resolve(file).toLowerCase() === path.resolve(command).toLowerCase();
}

// taskkill cannot find children whose parent has already exited, so look for them by parent and start time.
async function killLeftovers(pid, startedAt, endedAt) {
  if (!WINDOWS) return void (await killTree(pid)); // the group can outlive its leader
  const list = await processes();
  if (!list) return;
  const children = (parent, from, to) => list.filter((p) => p.parent === parent && p.pid !== parent && validPid(p.pid) && p.created !== null && p.created >= from && p.created <= to);
  for (const child of children(pid, startedAt - 15_000, endedAt + 1000)) await killTree(child.pid);
}

// Resolves when the run is over. Throws only when the input is wrong, onStart fails, or the process cannot be ended.
export async function runAgent({ command, args = [], cwd, prompt, timeoutMs, signal, onStart }) {
  if (!path.isAbsolute(command || "") || (WINDOWS && !/\.exe$/i.test(command))) throw new BotError("RUNNER_COMMAND_INVALID", `Program ka poora path chahiye (Windows par .exe): ${command}`);
  if (!Array.isArray(args) || args.some((a) => typeof a !== "string")) throw new BotError("RUNNER_COMMAND_INVALID", "args text ki list honi chahiye.");
  if (!(timeoutMs > 0 && timeoutMs <= MAX_MINUTES * 60_000)) throw new BotError("RUNNER_LIMIT_INVALID", `timeoutMs 1 se ${MAX_MINUTES} minute tak ho sakta hai.`);
  if (typeof prompt !== "string" || !prompt.trim()) throw new BotError("RUNNER_PROMPT_EMPTY", "Prompt khali hai.");
  const { dir } = linkedWorktree(cwd);

  const began = Date.now();
  const result = (reason, more) => ({ reason, exitCode: null, durationMs: Date.now() - began, summary: "", turns: null, costUsd: null, isError: null, ...more });
  if (signal?.aborted) return result("stopped");

  let child;
  try {
    child = spawn(command, args, { cwd: dir, shell: false, windowsHide: true, detached: !WINDOWS, stdio: ["pipe", "pipe", "pipe"], env: agentEnvironment() });
  } catch (e) {
    return result("failed_to_start", { summary: summarize(e.message) });
  }
  const startedAt = new Date();
  const stdout = collector();
  const stderr = collector(64 * 1024);
  child.stdout.on("data", stdout.add);
  child.stderr.on("data", stderr.add);
  for (const stream of [child.stdin, child.stdout, child.stderr]) stream.on("error", () => {}); // the agent may exit early
  const closed = new Promise((r) => child.once("close", r));
  let startError = null;
  const ended = new Promise((r) => {
    child.once("exit", (code) => r({ code, at: Date.now() }));
    child.on("error", (e) => { if (!child.pid) { startError = e; r({ code: null, at: Date.now() }); } });
  });
  if (!child.pid) {
    await ended;
    return result("failed_to_start", { summary: summarize(startError?.message) });
  }

  // First cause wins: "timed_out", "stopped" or "start_error".
  let cause = null;
  let fire;
  const interrupted = new Promise((r) => { fire = r; });
  const stop = (why) => { cause ??= why; fire(null); };
  const onAbort = () => stop("stopped");
  const timer = setTimeout(() => stop("timed_out"), timeoutMs);
  signal?.addEventListener("abort", onAbort, { once: true });
  if (signal?.aborted) onAbort();
  let onStartError;
  // The agent gets its work only after the caller has saved the PID, so a crash cannot leave an unknown agent at work.
  Promise.resolve().then(() => onStart?.({ pid: child.pid, startedAt })).then(
    () => { if (!cause) child.stdin.end(prompt); },
    (e) => { onStartError = e; stop("start_error"); },
  );

  try {
    let end = await Promise.race([ended, interrupted]);
    for (let i = 0; !end && i < 5; i++) {
      await killTree(child.pid);
      end = await Promise.race([ended, sleep(3000)]);
    }
    if (!end) throw new BotError("RUNNER_KILL_FAILED", `Agent process ${child.pid} band nahi hua. User khud Task Manager se band kare.`);
    const why = cause; // a stop that arrives from here on is too late
    await killLeftovers(child.pid, startedAt.getTime(), end.at);
    await Promise.race([closed, sleep(3000)]); // the last output; a leftover process could hold the pipe open
    if (onStartError) throw onStartError;
    return result(why ?? "exited", { exitCode: end.code, durationMs: end.at - began, ...readResult(stdout.text(), stderr.text()) });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    for (const stream of [child.stdin, child.stdout, child.stderr]) stream.destroy();
    child.unref();
  }
}
