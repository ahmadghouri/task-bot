// Ways to a preview from outside this PC. Private: Tailscale serve, on a port of its own. Public: a cloudflared quick
// tunnel, only when the project allows it and the owner asked for it at this start.
import fs from "node:fs";
import path from "node:path";
import { BotError } from "../errors.js";
import { gh, withBodyFile } from "../exec.js";
import { tailscale, tailscaleName } from "../tailscale.js";
import { sleep } from "../util.js";

const target = (port) => `http://127.0.0.1:${port}`;

// What Tailscale does with this port now: "free", "ours" or "other".
async function portUse(port) {
  const config = JSON.parse((await tailscale("serve", "status", "--json")).trim() || "{}") ?? {};
  const web = Object.entries(config.Web ?? {}).find(([host]) => host.endsWith(`:${port}`))?.[1];
  if (!web && !config.TCP?.[port]) return "free";
  const handlers = Object.values(web?.Handlers ?? {});
  return handlers.length === 1 && handlers[0].Proxy === target(port) ? "ours" : "other";
}

export const phoneOrigin = async (port) => `https://${(await tailscaleName()).toLowerCase()}:${port}`;

export async function openPhone(port) {
  if ((await portUse(port)) === "other") throw new BotError("PREVIEW_PHONE_BUSY", `Tailscale par port ${port} pehle se kisi aur cheez ke liye set hai, usay nahi chhera.`);
  await tailscale("serve", "--bg", `--https=${port}`, target(port));
}

// Tailscale keeps the setting over restarts, so it is removed after a crash too. Only our own is touched.
export async function closePhone(port) {
  if ((await portUse(port)) === "ours") await tailscale("serve", `--https=${port}`, "off");
}

export function cloudflared() {
  const { LOCALAPPDATA = "" } = process.env;
  const exe = [
    process.env.TASKBOT_CLOUDFLARED, "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe", "C:\\Program Files\\cloudflared\\cloudflared.exe",
    LOCALAPPDATA && path.join(LOCALAPPDATA, "Microsoft", "WinGet", "Links", "cloudflared.exe"), "/usr/local/bin/cloudflared", "/usr/bin/cloudflared",
  ].find((f) => f && fs.existsSync(f));
  if (!exe) throw new BotError("PREVIEW_TUNNEL_MISSING", "cloudflared is PC par nahi mila. Public link ke liye pehle usay install karein.");
  return /\.[cm]?js$/.test(exe) ? { command: process.execPath, first: [exe] } : { command: exe, first: [] }; // tests use a script
}

export const tunnelArgs = (port) => ["tunnel", "--no-autoupdate", "--url", target(port)];

// cloudflared prints the address it was given.
export async function tunnelOrigin(service, { until, stopped }) {
  while (!stopped() && service.running() && Date.now() < until) {
    const found = service.raw().match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?![\w.-])/i);
    if (found) return found[0].toLowerCase();
    await sleep(200);
  }
  return null;
}

// Only for the public link: a local or private one would open for nobody else.
export async function commentOnPr(url, cwd, { origin, head, until }) {
  const body = `**Preview**\n\n${origin}\n\nBuilt from commit ${head.slice(0, 7)}. Temporary link: available until ${until.toISOString().slice(0, 16).replace("T", " ")} UTC at the latest, and only while the author's computer is on.`;
  const r = await withBodyFile(body, (f) => gh(cwd, "pr", "comment", url, "--body-file", f));
  if (!r.ok) throw new BotError("PREVIEW_COMMENT_FAILED", `PR par link nahi likha ja saka: ${r.out}`);
}
