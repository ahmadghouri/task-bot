// Builds a GitHub Actions workflow from what the project has. Pure text: nothing is written or run here.
import { CHECKS } from "../quality/config.js";
import { redact } from "../redact.js";
import { CHECKOUT, RUNNER, SETUP_NODE, SETUP_PNPM } from "./pins.js";

const PNPM_OF_LOCK = { 5: 7, 6: 8, 9: 10 };
const quoted = (s) => JSON.stringify(s); // a JSON string is also a YAML string
const indent = (n, text) => text.split("\n").map((l) => (l ? " ".repeat(n) + l : l)).join("\n");

// A command is written for this PC and saved in a private file; the workflow is public to everyone who sees the repo.
function whyNotPortable(command) {
  if (redact(command) !== command) return "is mein password/token jaisa text hai";
  if (command.includes("${{")) return "is mein GitHub Actions ka expression hai";
  if (/[\r\n]/.test(command)) return "is mein ek se zyada lines hain";
  if (/\b[A-Za-z]:[\\/]|(?:^|\s)[\w.-]*\\[\w.-]|\.(?:cmd|bat|exe|ps1)\b|%\w+%|\$env:|(?:^|&\s*)set\s+\w+=/i.test(command)) return "ye sirf Windows par chalti hai";
  if (/(?:^|[\s"'=])(?:~|\/(?:home|Users|mnt|root))\//.test(command)) return "is mein is PC ka path hai";
  return "";
}

const step = ({ name, id, when, dir, run, uses, input }) => {
  const lines = [];
  if (name) lines.push(`name: ${quoted(name)}`);
  if (id) lines.push(`id: ${id}`);
  if (when) lines.push(`if: ${when}`);
  if (uses) lines.push(`uses: ${uses}`);
  if (input) lines.push("with:", ...Object.entries(input).map(([k, v]) => (Array.isArray(v) ? `  ${k}: |\n${indent(4, v.join("\n"))}` : `  ${k}: ${typeof v === "string" ? quoted(v) : v}`)));
  if (dir && dir !== ".") lines.push(`working-directory: ${quoted(dir)}`);
  if (run) lines.push(`run: |\n${indent(2, run)}`);
  return `- ${indent(2, lines.join("\n")).trimStart()}`;
};

const at = (dir, file) => (dir === "." ? file : `${dir}/${file}`);

function installCommand({ pm, lock, berry }) {
  if (!lock) return `${pm} install`;
  if (pm === "yarn") return berry ? "yarn install --immutable" : "yarn install --frozen-lockfile";
  return pm === "npm" ? "npm ci" : "pnpm install --frozen-lockfile";
}

function setupSteps(installs, node, setupCommand) {
  const steps = [step({ uses: CHECKOUT, input: { "persist-credentials": false } })];
  const pnpm = installs.find((i) => i.pm === "pnpm");
  if (pnpm) steps.push(step({ uses: SETUP_PNPM, input: pnpm.pinned ? { package_json_file: at(pnpm.dir, "package.json") } : { version: PNPM_OF_LOCK[pnpm.lockVersion] ?? 10 } }));
  const cached = installs.filter((i) => i.lock && i.pm === installs[0].pm);
  steps.push(step({ uses: SETUP_NODE, input: { ...node, ...(cached.length && { cache: installs[0].pm, "cache-dependency-path": cached.map((i) => at(i.dir, i.lock)) }) } }));
  if (setupCommand) steps.push(step({ name: "Install", id: "install", run: setupCommand }));
  else installs.forEach((i, n) => steps.push(step({ name: installs.length > 1 ? `Install ${i.dir}` : "Install", ...(n === installs.length - 1 && { id: "install" }), dir: i.dir, run: installCommand(i) })));
  return steps;
}

const AFTER_INSTALL = "${{ !cancelled() && steps.install.outcome == 'success' }}"; // one run reports every failing check
const job = (id, minutes, steps) => `  ${id}:\n    runs-on: ${RUNNER}\n    timeout-minutes: ${minutes}\n    steps:\n${indent(6, steps.join("\n"))}`;

function jobId(dir, used) {
  const base = (dir === "." ? "checks" : dir.replace(/[^\w-]+/g, "-").replace(/^(?![A-Za-z_])/, "p-")) || "checks";
  let id = base;
  for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
  used.add(id);
  return id;
}

// The checks the user approved in .taskbot.json, or else what each package offers.
function checkJobs(stack, checks, setupCommand, notes) {
  const configured = Object.entries(checks);
  if (configured.length) {
    const kept = configured.filter(([name, command]) => {
      const why = whyNotPortable(command);
      if (why) notes.push(`checks.${name} shamil nahi: ${why}.`);
      return !why;
    });
    return kept.length ? [{ dir: ".", installs: stack.installs, setupCommand, commands: kept.map(([name, run]) => ({ name, run, dir: "." })) }] : [];
  }
  const main = stack.packages.find((p) => p.dir === ".")?.checks || {};
  return stack.packages.flatMap((p) => {
    const mine = CHECKS.filter((c) => p.checks[c] && (p.dir === "." || p.install.dir !== "." || !main[c])); // a root script already covers its workspace
    return mine.length ? [{ dir: p.dir, installs: [p.install], commands: mine.map((c) => ({ name: c, run: p.checks[c], dir: p.dir })) }] : [];
  });
}

function e2eJobs(stack, checks, notes) {
  if (Object.values(checks).some((c) => /e2e|playwright|cypress/i.test(c))) return []; // the user's own checks run them
  return stack.packages.filter((p) => p.e2e).flatMap(({ dir, e2e, install }) => {
    if (!e2e.startsServer) {
      notes.push(`${dir === "." ? "Root" : dir} ke e2e tests (${e2e.tool}) shamil nahi: ${e2e.tool === "playwright" ? "playwright.config mein webServer nahi, is liye" : ""} ye maloom nahi ke app kaise start hoti hai.`.replace(":  ", ": "));
      return [];
    }
    const exec = { npm: "npx", pnpm: "pnpm exec", yarn: "yarn" }[install.pm];
    return [{ dir, install, commands: [{ name: "browsers", run: `${exec} playwright install --with-deps`, dir }, { name: "e2e", run: `${install.pm} run ${e2e.script}`, dir }] }];
  });
}

// node: { "node-version-file": ... } or { "node-version": ... }
// -> { yaml, jobs: [names], notes }; yaml is null when there is nothing to check
export function buildWorkflow(stack, { base, checks = {}, setupCommand, node }) {
  const notes = [...stack.notes];
  if (stack.installs.some((i) => i.pm === "bun")) return { yaml: null, jobs: [], notes: [...notes, "bun abhi support nahi: workflow khud likhna hoga."] };
  const why = setupCommand && whyNotPortable(setupCommand);
  if (why) notes.push(`setup_command istemal nahi hui: ${why}. Us ki jagah aam install command hai.`);
  const used = new Set();
  const jobs = [];
  for (const j of stack.installs.length ? checkJobs(stack, checks, why ? undefined : setupCommand, notes) : []) {
    const id = jobId(j.dir, used);
    jobs.push([id, job(id, 20, [...setupSteps(j.installs, node, j.setupCommand), ...j.commands.map((c) => step({ ...c, when: AFTER_INSTALL }))])]);
  }
  const names = new Set([...Object.keys(checks), ...stack.packages.flatMap((p) => Object.keys(p.checks))]);
  if (jobs.length && !names.has("test")) notes.push("Koi test check nahi mila, is liye ye CI tests NAHI chalata.");
  for (const e of e2eJobs(stack, checks, notes)) {
    const id = jobId(e.dir === "." || used.has(jobId(e.dir, new Set())) ? `${e.dir === "." ? "" : `${e.dir}-`}e2e` : e.dir, used);
    jobs.push([id, job(id, 30, [...setupSteps([e.install], node), ...e.commands.map((c) => step(c))])]);
  }
  for (const i of stack.installs) {
    if (!i.lock) notes.push(`${i.dir === "." ? "Root" : i.dir} mein lockfile nahi: har run mein versions badal sakte hain.`);
    if (i.pm === "pnpm" && !i.pinned) notes.push(`pnpm ka version lockfile se andazan ${PNPM_OF_LOCK[i.lockVersion] ?? 10} rakha hai. Behtar: package.json mein "packageManager".`);
    if (i.berry && !i.yarnPath) notes.push("Yarn 2+ hai lekin .yarnrc.yml mein yarnPath nahi: runner ka yarn 1 chalega aur install fail ho sakti hai.");
  }
  const databases = [...new Set(stack.packages.flatMap((p) => p.databases))];
  if (databases.length) notes.push(`Project ${databases.join(", ")} istemal karta hai. Tests ko asli database chahiye to workflow mein "services" khud likhna hoga.`);
  if (stack.others.length) notes.push(`${stack.others.join(", ")} ka hissa bhi hai: us ka setup is workflow mein nahi.`);
  if (!jobs.length) return { yaml: null, jobs: [], notes };

  const yaml = `# Runs the project's checks on every pull request and on ${base}. Needs no secrets.
name: CI

on:
  pull_request:
  push:
    branches: [${quoted(base)}]

permissions:
  contents: read

concurrency:
  group: ci-\${{ github.event_name }}-\${{ github.ref }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}

defaults:
  run:
    shell: bash

jobs:
${jobs.map(([, text]) => text).join("\n\n")}
`;
  return { yaml, jobs: jobs.map(([id]) => id), notes };
}
