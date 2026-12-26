// Finds and ends everything one launcher started. A process is only touched when PID, start time and program all match
// what was seen while it was certainly ours: Windows gives a free PID to the next program.
import { execFile } from "node:child_process";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { alive, killTree, processes, processMatches } from "../runner/process.js";
import { sleep } from "../util.js";

const WINDOWS = process.platform === "win32";
const MAX_KNOWN = 200;
const time = (d) => new Date(d ?? NaN).getTime();
const same = (a, b) => a.pid === b.pid && a.created !== null && a.created === b.created && a.file === b.file;

// list: all processes of the PC. -> those that come from the launcher, also when a process in between has ended.
export function descendants(list, { pid, startedAt, known = [] }) {
  const started = time(startedAt);
  const root = list.find((p) => p.pid === pid);
  const rootIsOurs = root && root.created !== null && root.created >= started - 15_000 && root.created <= started + 2000;
  // A parent PID used again by a later program: only children from before that belong to us.
  const parents = Number.isFinite(started) ? [{ pid, from: started - 15_000, to: root && !rootIsOurs ? root.created : Infinity }] : [];
  const found = new Map();
  for (const k of known) {
    const now = list.find((p) => p.pid === k.pid);
    if (now && same(now, k)) found.set(now.pid, now);
    parents.push({ pid: k.pid, from: k.created, to: now && !same(now, k) ? now.created : Infinity });
  }
  for (const parent of parents) {
    for (const p of list) {
      if (p.parent !== parent.pid || p.pid === parent.pid || p.pid <= 4 || p.pid === process.pid || p.pid === pid || found.has(p.pid)) continue;
      if (p.created === null || p.created < parent.from || p.created >= parent.to) continue;
      found.set(p.pid, p);
      parents.push({ pid: p.pid, from: p.created, to: Infinity });
    }
  }
  return [...found.values()].slice(0, MAX_KNOWN).map(({ pid, created, file }) => ({ pid, created, file }));
}

// One look at the PC for several launchers. null = Windows did not answer (or this is not Windows).
export async function snapshot(launchers) {
  if (!WINDOWS) return null;
  const list = await processes();
  return list && launchers.map((l) => descendants(list, l));
}

// Ends the launcher and all it started. True only when nothing of it is left. Unknown = false, and nothing is killed.
// running: the caller is the parent and has not seen it exit, so the PID is certainly the launcher's.
// parent: the caller started it, but it may have exited.
export async function endTree(launcher, { running = false, parent = running } = {}) {
  const root = { pid: launcher.pid, startedAt: launcher.startedAt, command: process.execPath };
  const ours = running || (!WINDOWS && parent) ? true : alive(root.pid) ? await processMatches(root) : false; // elsewhere the group can outlive its leader
  if (ours === null) return false;
  const [before] = (await snapshot([launcher])) ?? [];
  if (ours && !(await killTree(root.pid))) return false;
  if (!WINDOWS) return true; // the whole group is gone
  for (let i = 0; i < 3; i++) {
    const [left] = (await snapshot([{ ...launcher, known: before ?? launcher.known }])) ?? [];
    if (left && !left.length) return true;
    if (left) for (const p of left) await killTree(p.pid); // found a moment ago by PID and start time
    else await sleep(500);
  }
  return false;
}

export const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once("error", reject).listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

export const answers = (port, host = "127.0.0.1", ms = 1000) => new Promise((resolve) => {
  const s = net.connect({ port, host });
  const end = (ok) => { s.destroy(); resolve(ok); };
  s.setTimeout(ms, () => end(false)).once("connect", () => end(true)).once("error", () => end(false));
});

// The addresses under which other computers know this one.
export const outsideAddresses = () => Object.values(os.networkInterfaces()).flat().filter((a) => !a.internal && !/^fe80/i.test(a.address)).map((a) => a.address);
export async function openToNetwork(port, addresses = outsideAddresses()) {
  return (await Promise.all(addresses.map((a) => answers(port, a)))).some(Boolean);
}

// PIDs that listen on a port; null when that is not known. The state name is translated by Windows, so it is not read.
export function listeners(port) {
  if (!WINDOWS) return Promise.resolve(null);
  const file = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "netstat.exe");
  return new Promise((resolve) => execFile(file, ["-ano"], { windowsHide: true, timeout: 20_000, maxBuffer: 20 * 1024 * 1024 }, (error, out) => {
    if (error) return resolve(null);
    const rows = out.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter(([proto, local, remote]) => /^TCP/.test(proto) && local?.endsWith(`:${port}`) && remote?.endsWith(":0"));
    resolve([...new Set(rows.map((r) => Number(r.at(-1))))]);
  }));
}
