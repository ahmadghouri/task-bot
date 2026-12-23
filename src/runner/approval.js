// The owner's approval. There is no MCP tool, webhook or Discord command for it: the owner reads the whole plan in a
// terminal and types a code that is shown only there. This stops mistakes and ordinary agent behaviour, not a
// hostile program that runs as the same Windows user.
import { randomInt } from "node:crypto";
import os from "node:os";
import { BotError } from "../errors.js";
import { APPROVAL_MS, audit, expireRuns, findRun, saveApproval } from "../services/runs.js";
import { buildPlan } from "./plan.js";
import { visible } from "./prompt.js";
import { forceClose, recoverRun } from "./recover.js";

const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

export function assertOwnerTerminal({ interactive, env }) {
  if (!interactive || env.CLAUDE_CODE_CHILD_SESSION)
    throw new BotError("NOT_INTERACTIVE", "Ye kaam sirf user khud, apne terminal mein kar sakta hai. Agent, script ya pipe se nahi hota.");
}

const RULE = "─".repeat(60);
function describe(run, p) {
  return [
    `Run ${run._id}`,
    `Task:      TB-${p.number} ${visible(p.title)}`,
    `Project:   ${visible(p.project)}`,
    `Folder:    ${visible(p.worktree)}`,
    `Commit:    ${p.head}`,
    `Had:       ${p.limits.maxMinutes} minute, $${p.limits.maxCostUsd}`,
    `Program:   ${visible(p.command)}`,
    "Arguments:",
    ...p.args.map((a) => `  ${visible(JSON.stringify(a))}`),
    ...(p.secrets.length ? ["", "⚠️ Is folder mein secrets wali files lagti hain. Agent inhein parh kar AI provider ko bhej sakta hai:", ...p.secrets.slice(0, 50).map((f) => `  ${visible(f)}`), ...(p.secrets.length > 50 ? [`  aur ${p.secrets.length - 50}`] : [])] : []),
    "", "Agent ko bheja jane wala poora text:", RULE, p.prompt, RULE,
    "Agent sirf files badlega. Commit, push aur PR nahi hoga, aap khud dekh kar karenge.",
  ].join("\n");
}

async function askCode(io, text) {
  const code = newCode();
  const typed = await io.ask(`\n${text}\nCode: ${code}\nCode likho (chhorne ke liye sirf Enter): `);
  if (String(typed ?? "").trim().toUpperCase() !== code) throw new BotError("NOT_APPROVED", "Code nahi mila, kuch manzoor nahi hua.");
}

export async function approveRun(id, io, deps) {
  assertOwnerTerminal(io);
  await expireRuns();
  const run = await findRun(id);
  if (run.state !== "awaiting_approval") throw new BotError("RUN_NOT_WAITING", `Ye run manzoori ke intezar mein nahi, is ki halat: ${run.state}.`);
  const plan = await buildPlan(run, deps);
  io.write(describe(run, plan));
  await askCode(io, "Upar sab theek hai to manzoor karo. Manzoori ek dafa aur 30 minute ke liye hai.");
  // The owner may have read for a long time.
  if ((await buildPlan(run, deps)).hash !== plan.hash) throw new BotError("PLAN_CHANGED", "Parhne ke dauran task, folder ya settings badal gayin. Dobara chala kar naya plan dekho.");
  const saved = await saveApproval(run, plan, { approver: os.userInfo().username, host: os.hostname() });
  await audit("run_approve", saved, { actor: "owner:terminal" });
  return `✅ Manzoor. Runner ${APPROVAL_MS / 60_000} minute ke andar isay shuru karega (npm run runner chal raha hona chahiye).\nRokne ke liye: npm run runner -- --stop`;
}

// For a run that recovery could not decide about.
export async function clearRun(id, io, deps) {
  assertOwnerTerminal(io);
  const run = await findRun(id);
  if (run.state !== "running") throw new BotError("RUN_NOT_RUNNING", `Ye run chal nahi raha, is ki halat: ${run.state}.`);
  if (run.leases.run.until > new Date()) throw new BotError("RUN_ALIVE", "Is run ka runner zinda hai. Rokne ke liye: npm run runner -- --stop");
  if (await recoverRun(run, deps)) return "✅ Process band hai, run khatam kar diya gaya.";
  io.write(`Run ${run._id}\nPID: ${run.pid ?? "save nahi hua"}\nProgram: ${visible(run.command)}\nFolder: ${visible(run.worktree)}\nPehle Task Manager mein dekho ke ye program is run ke liye ab nahi chal raha.`);
  await askCode(io, "Agent ka process pakka band hai?");
  if (!(await forceClose(await findRun(id), deps))) throw new BotError("RUN_ALIVE", "Run ki halat is dauran badal gayi. run_status dekho.");
  return "✅ Run band kar diya gaya. Naye run ke liye nayi request aur manzoori chahiye.";
}
