import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { deployWorkflow } from "../ci/deploy.js";
import { existingWorkflows, WORKFLOWS } from "../ci/existing.js";
import { fenced } from "../ci/report.js";
import { inspectStack } from "../ci/stack.js";
import { buildWorkflow } from "../ci/workflow.js";
import { isOpen } from "../domain/ready.js";
import { BotError } from "../errors.js";
import { isInside } from "../git/worktrees.js";
import { qualityConfig } from "../quality/config.js";
import { baseBranch, CONFIG_FILE, projectConfig } from "../repo.js";
import { claimTask } from "../services/claims.js";
import { openProject } from "../services/projects.js";
import { openTask, projectDir } from "./common.js";

export const name = "setup_ci";
export const config = {
  description:
    "Project ke liye GitHub Actions CI workflow tajweez karo: har PR par project ke apne checks chalte hain. Pehle sirf dikhata hai, kuch likhta nahi. write: true sirf tab jab user ne preview dekh kar haan kaha ho: file task ki branch par banti hai aur PR se hi aage jati hai. Pehle se maujood workflow kabhi nahi badalta. Deploy bot khud kabhi nahi karta.",
  inputSchema: z.strictObject({
    project_dir: projectDir,
    write: z.boolean().default(false).describe("True = file(s) task ki branch ke folder mein likho. Sirf user ke saaf kehne par"),
    deploy: z.boolean().default(false).describe("True = haath se chalne wale deploy workflow ka khaali template bhi (GitHub par user ki ijazat ke baad chalta hai). Sirf user mange to"),
  }),
};

const CI_FILE = `${WORKFLOWS}/ci.yml`;
const DEPLOY_FILE = `${WORKFLOWS}/deploy.yml`;

function nodeVersion(root, stack, notes) {
  for (const f of [".nvmrc", ".node-version"]) if (fs.existsSync(path.join(root, f))) return { "node-version-file": f };
  const named = stack.packages.find((p) => p.engines);
  if (named) return { "node-version-file": named.dir === "." ? "package.json" : `${named.dir}/package.json` };
  const major = Number(process.versions.node.split(".")[0]);
  notes.push(`Node ka version project mein likha nahi, is PC wala (${major}) rakha hai.`);
  return { "node-version": major };
}

function write(root, files) {
  const taken = files.find((f) => fs.existsSync(path.join(root, f.file)));
  if (taken) throw new BotError("WORKFLOW_EXISTS", `${taken.file} pehle se hai. Bot kisi workflow ko nahi badalta. Kuch nahi likha.`);
  // Checked before anything is created: a link could lead out of the project.
  if ([".github", WORKFLOWS].map((d) => path.join(root, d)).some((d) => fs.existsSync(d) && !isInside(d, root))) throw new BotError("PATH_OUTSIDE", `${WORKFLOWS} project ke folder se bahar jata hai. Kuch nahi likha.`);
  fs.mkdirSync(path.join(root, WORKFLOWS), { recursive: true });
  for (const f of files) fs.writeFileSync(path.join(root, f.file), f.text, { flag: "wx" }); // wx: never replaces a file
}

export async function handler({ project_dir, write: wanted, deploy }, meta) {
  const { repo, task } = wanted ? await openTask(project_dir, meta) : await openProject(project_dir, meta);
  const cfg = projectConfig(repo);
  const quality = qualityConfig(cfg);
  const base = await baseBranch(repo);
  if (!/^[\w][\w./-]*$/.test(base)) throw new BotError("BASE_UNSUPPORTED", `Base branch '${base}' ke naam ke saath workflow nahi ban sakta: khud likhna hoga.`);

  const existing = existingWorkflows(repo.root);
  const current = existing.filter((w) => w.checksPullRequests);
  const files = [];
  const lines = [];
  let built = null;
  if (current.length) {
    lines.push(
      "✅ Project ka apna CI pehle se hai. Bot isay nahi badalta aur doosra nahi banata: ci_status isi ka nateeja dikhata hai.",
      ...current.flatMap((w) => [`- ${w.file}`, ...w.hints.map((h) => `  - Mashwara: ${h}`)]),
    );
  } else {
    const stack = inspectStack(repo.root);
    const notes = [];
    built = buildWorkflow(stack, { base, checks: quality.checks, setupCommand: quality.setup_command, node: nodeVersion(repo.root, stack, notes) });
    built.notes.push(...(built.yaml ? notes : []));
    if (built.yaml) files.push({ file: CI_FILE, text: built.yaml });
    else if (!deploy) throw new BotError("CI_NOT_POSSIBLE", [`Is project ke liye workflow khud nahi ban saka: Node package ya chalne layak check nahi mila. User ${CONFIG_FILE} mein "checks" set kare, ya workflow khud likhe.`, ...built.notes.map((n) => `- ${n}`)].join("\n"));
  }
  if (deploy) files.push({ file: DEPLOY_FILE, text: deployWorkflow(base) });
  if (wanted && !files.length) throw new BotError("WORKFLOW_EXISTS", `Project ka apna CI pehle se hai (${current.map((w) => w.file).join(", ")}). Kuch nahi likha.`);

  if (wanted) {
    if (!isOpen(task)) throw new BotError("TASK_NOT_OPEN", `Task TB-${task.number} '${task.status}' hai. Pehle start_task.`);
    await claimTask(task._id, meta.session, { limit: Infinity, client: meta.client });
    write(repo.root, files);
  }

  if (built?.notes.length) lines.push("Khayal rakhein:", ...built.notes.map((n) => `- ${n}`));
  for (const f of files) lines.push(`\n${wanted ? "✅ Likh diya" : "👀 Preview (kuch nahi likha)"}: ${f.file}`, fenced(f.text).replace("text\n", "yaml\n"));
  lines.push("", ...(files.length && !wanted ? ["👉 User ko dikhao. Wo haan kahe to task ki branch par setup_ci ko write: true ke saath chalao."] : []),
    ...(wanted ? ["👉 File dekho, commit karo, phir finish_task. Push par GitHub 'workflow scope' mange to user chalaye: gh auth refresh -s workflow"] : []),
    ...(built?.yaml ? ["Ye workflow yahan chala kar NAHI dekha gaya: pehla asli saboot PR par us ka apna run hai."] : []),
    `CI pass hone tak PR ko tayyar na kehna ho to user ${CONFIG_FILE} mein "require_ci": true${built?.jobs.length ? ` ya ${JSON.stringify(built.jobs)}` : " ya [\"check ka naam\"]"} likhe.`);
  return {
    text: lines.join("\n").trim(),
    data: { written: wanted ? files.map((f) => f.file) : [], preview: wanted ? [] : files.map((f) => f.file), jobs: built?.jobs ?? [], notes: built?.notes ?? [], existing },
  };
}
