// npm run phone            -> opens the dashboard for your own devices, over Tailscale
// npm run phone -- --off   -> closes it again
// "serve" reaches only devices signed in to your own Tailscale account. "funnel" would be the whole internet: never used here.
import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import { readDashboardConfig } from "../src/dashboard/server/config.js";
import { saveSetting, setting } from "../src/env.js";
import { redact } from "../src/redact.js";

const exe = [process.env.TASKBOT_TAILSCALE, "C:\\Program Files\\Tailscale\\tailscale.exe", "/usr/bin/tailscale", "/usr/local/bin/tailscale"].find((f) => f && fs.existsSync(f));
const [command, first] = /\.[cm]?js$/.test(exe ?? "") ? [process.execPath, [exe]] : [exe, []]; // tests use a script
const tailscale = async (...args) => (await promisify(execFile)(command, [...first, ...args], { windowsHide: true, timeout: 30_000 })).stdout;
const help = (text) => Object.assign(new Error(text), { help: true });

const INSTALL = `Tailscale is PC par nahi mila. Ye aap ke phone aur PC ke beech private rasta banata hai (free).
1. https://tailscale.com/download se PC par install karein aur login karein
2. Phone par Tailscale app install karein, usi account se login karein
3. Phir dobara: npm run phone`;

async function main() {
  const off = process.argv.includes("--off");
  if (!exe) throw help(INSTALL);
  if (off) {
    await tailscale("serve", "--https=443", "off").catch(() => {}); // it may be off already
    for (const name of ["DASHBOARD_ORIGIN", "DASHBOARD_ALLOW_REMOTE"]) saveSetting(name, null);
    return "✅ Phone se rasta band. Dashboard dobara chalayein: Ctrl+C, phir npm run dashboard";
  }
  const host = setting("DASHBOARD_HOST").trim();
  if (host && !["127.0.0.1", "localhost"].includes(host.toLowerCase())) throw help("DASHBOARD_HOST ko .env mein khali karein. Dashboard sirf isi PC par sune, baqi kaam Tailscale karega.");
  let status;
  try {
    status = JSON.parse(await tailscale("status", "--json"));
  } catch {
    throw help("Tailscale se jawab nahi mila. Tailscale app khol kar login karein, phir dobara: npm run phone");
  }
  const name = status.Self?.DNSName?.replace(/\.$/, "");
  if (status.BackendState !== "Running" || !/^[a-z0-9.-]+\.ts\.net$/i.test(name ?? "")) throw help("Tailscale chalu nahi ya login nahi. App khol kar Connect karein, phir dobara: npm run phone");
  if (!status.CertDomains?.length) throw help("Tailscale mein HTTPS on nahi. https://login.tailscale.com/admin/dns par MagicDNS aur HTTPS Certificates on karein, phir dobara: npm run phone");

  const origin = `https://${name}`;
  const other = setting("DASHBOARD_ORIGIN").trim();
  if (other && other !== origin) throw help(`DASHBOARD_ORIGIN pehle se kisi aur pate par set hai (${other}). Wo nahi chahiye to .env se wo line hata dein.`);
  await tailscale("serve", "--bg", `http://127.0.0.1:${setting("DASHBOARD_PORT").trim() || 4781}`);
  saveSetting("DASHBOARD_ORIGIN", origin);
  saveSetting("DASHBOARD_ALLOW_REMOTE", "true");
  readDashboardConfig(); // refuses a combination that would not start
  return `✅ Phone ke liye tayyar.
1. Dashboard dobara chalayein: Ctrl+C, phir npm run dashboard
2. Phone par Tailscale on ho, phir kholein: ${origin}
Login wahi email aur password hai. PC aur dashboard dono chalu hone chahiye. Band karna ho: npm run phone -- --off`;
}

try {
  console.log(await main());
} catch (e) {
  console.error((e.help ? "" : "❌ ") + redact(e.message));
  process.exitCode = 1;
}
