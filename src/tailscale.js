// The Tailscale program on this PC. "serve" reaches only devices of the owner's own Tailscale network.
// "funnel" would be the whole internet: it is never used.
import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { BotError } from "./errors.js";

const exe = () => [process.env.TASKBOT_TAILSCALE, "C:\\Program Files\\Tailscale\\tailscale.exe", "/usr/bin/tailscale", "/usr/local/bin/tailscale"].find((f) => f && fs.existsSync(f));
export const tailscaleFound = () => Boolean(exe());

export async function tailscale(...args) {
  const file = exe();
  if (!file) throw new BotError("TAILSCALE_MISSING", "Tailscale is PC par nahi mila. Pehle npm run phone chalayein");
  const [command, first] = /\.[cm]?js$/.test(file) ? [process.execPath, [file]] : [file, []]; // tests use a script
  return (await promisify(execFile)(command, [...first, ...args], { windowsHide: true, timeout: 30_000 })).stdout;
}

// This PC's name in the owner's network, when it is connected and may use HTTPS.
export async function tailscaleName() {
  let status;
  try {
    status = JSON.parse(await tailscale("status", "--json"));
  } catch (e) {
    throw e.code === "TAILSCALE_MISSING" ? e : new BotError("TAILSCALE_OFF", "Tailscale se jawab nahi mila. Tailscale app khol kar login karein");
  }
  const name = status.Self?.DNSName?.replace(/\.$/, "");
  if (status.BackendState !== "Running" || !/^[a-z0-9.-]+\.ts\.net$/i.test(name ?? "")) throw new BotError("TAILSCALE_OFF", "Tailscale chalu nahi ya login nahi. App khol kar Connect karein");
  if (!status.CertDomains?.length) throw new BotError("TAILSCALE_OFF", "Tailscale mein HTTPS on nahi. https://login.tailscale.com/admin/dns par MagicDNS aur HTTPS Certificates on karein");
  return name;
}
