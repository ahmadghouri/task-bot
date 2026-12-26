// One supervised command of a preview: started through launch.js, its output kept short, ended with all its children.
import { spawn } from "node:child_process";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { BotError } from "../errors.js";
import { redact } from "../redact.js";
import { collector } from "../runner/output.js";
import { sleep } from "../util.js";
import { baseEnvironment } from "./environment.js";
import { endTree } from "./tree.js";

const LAUNCH = fileURLToPath(new URL("./launch.js", import.meta.url));
const KEEP = 64 * 1024;
export const OUTPUT_LIMIT = 4000;

// save({ pid, startedAt }) must be done before the command runs: without a saved PID a crash could not be cleaned up.
export async function startService({ name, command, args, cwd, env, secrets = [], save }) {
  const out = collector(KEEP);
  let raw = ""; // the last bit, uncut, for whoever has to read an address from it
  // detached: elsewhere a process group of its own. On Windows Node would otherwise let the launcher die together with
  // the supervisor, before it could end its command.
  const child = spawn(process.execPath, [LAUNCH], { cwd, env: env ?? baseEnvironment(), windowsHide: true, detached: true, stdio: ["pipe", "pipe", "pipe"] });
  const startedAt = new Date();
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (d) => { out.add(d); raw = (raw + d).slice(-KEEP); });
    stream.on("error", () => {});
  }
  child.stdin.on("error", () => {});
  let code;
  const exited = new Promise((r) => {
    child.once("exit", (c) => { code = c ?? 1; r(code); });
    child.on("error", () => { if (!child.pid) { code = 127; r(code); } });
  });
  if (!child.pid) throw new BotError("PREVIEW_START_FAILED", `${name}: process shuru nahi hua.`);

  const service = {
    name, pid: child.pid, startedAt, known: [], exited,
    running: () => code === undefined,
    raw: () => raw,
    output() {
      let text = stripVTControlCharacters(out.text()).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
      for (const s of secrets) text = text.split(s).join("[REDACTED]");
      text = redact(text).trim(); // before the cut: half a secret is not recognised
      return (text.length > OUTPUT_LIMIT ? "…" + text.slice(1 - OUTPUT_LIMIT) : text).toWellFormed();
    },
    // True when nothing of it is left.
    async end() {
      const gone = await endTree(service, { running: code === undefined, parent: true });
      for (const stream of [child.stdin, child.stdout, child.stderr]) stream.destroy();
      child.unref();
      return gone;
    },
  };
  try {
    await save({ pid: child.pid, startedAt });
  } catch (e) {
    await service.end();
    throw e;
  }
  child.stdin.write(JSON.stringify({ command, args, cwd }) + "\n");
  return service;
}

const status = (host, port, path) => new Promise((resolve) => {
  const req = http.get({ host, port, path, agent: false, timeout: 5000, headers: { Host: `localhost:${port}` } }, (res) => { res.resume(); resolve(res.statusCode); });
  req.on("timeout", () => req.destroy()).on("error", () => resolve(0));
});

// Waits until the service answers. Vite and others listen on ::1 only, so both loopback addresses are tried. -> the host
export async function waitReady({ port, ready }, { until, stopped }) {
  while (!stopped()) {
    for (const host of ["127.0.0.1", "::1"]) {
      const code = await status(host, port, ready ?? "/");
      if (ready ? code >= 200 && code < 400 : code > 0 && code < 500) return host;
    }
    if (Date.now() >= until) return null;
    await sleep(300);
  }
  return null;
}
