// The dashboard's side: makes sure that a supervisor process is there while previews are.
import { spawn } from "node:child_process";
import path from "node:path";
import { BOT_DIR } from "../env.js";
import { hasLive } from "../services/previews.js";

let child;
export function ensureSupervisor() {
  if (child && child.exitCode === null && child.signalCode === null) return;
  // stdin is the lifeline: it closes when this process ends in any way. detached: it outlives us long enough to tidy up.
  child = spawn(process.execPath, [path.join(BOT_DIR, "preview-server.js")], { stdio: ["pipe", "ignore", "pipe"], windowsHide: true, detached: true });
  child.stderr.on("data", (d) => process.stderr.write(d)).on("error", () => {});
  child.stderr.unref?.();
  child.stdin.unref?.();
  child.stdin.on("error", () => {});
  child.on("error", (e) => console.error(`[dashboard] preview: ${e.message}`));
  child.unref();
}

// After a crash or a restart: ends what the last supervisor left.
export const recoverPreviews = async () => { if (await hasLive()) ensureSupervisor(); };
