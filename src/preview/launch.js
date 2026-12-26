// Runs one command of a preview and never outlives the supervisor. The command arrives on stdin, so nothing runs before
// the supervisor has saved this PID. stdin stays open; when it closes, the supervisor is gone and everything here ends.
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";

const WINDOWS = process.platform === "win32";
let child;
let ending = false;

function endAll() {
  if (ending) return;
  ending = true;
  if (!WINDOWS) return process.kill(-process.pid, "SIGKILL"); // the supervisor makes this process a group leader
  if (!child?.pid) return process.exit(1);
  const taskkill = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe");
  execFile(taskkill, ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, timeout: 20_000 }, () => process.exit(1));
}

const lines = createInterface({ input: process.stdin });
lines.once("line", (line) => {
  const { command, args, cwd } = JSON.parse(line);
  // args: a program with literal arguments. Otherwise the owner's own command line, which needs a shell.
  child = spawn(command, args ?? [], { cwd, shell: !args, windowsHide: true, stdio: ["ignore", "inherit", "inherit"] });
  child.on("error", (e) => { console.error(e.message); process.exit(127); });
  // While ending, wait for taskkill: Windows would end it together with this process, halfway through the tree.
  child.on("exit", (code) => { if (!ending) process.exit(code ?? 1); });
});
lines.on("close", endAll);
process.stdin.on("error", endAll);
