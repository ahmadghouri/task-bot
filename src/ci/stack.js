// Finds the Node packages of a project, how they are installed and what can be checked. Reads files, runs nothing.
import fs from "node:fs";
import path from "node:path";
import { detect } from "../quality/detect.js";
import { readJson } from "../util.js";

const LOCKS = { "pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "package-lock.json": "npm", "npm-shrinkwrap.json": "npm" };
const SKIP = /^(\.|node_modules$|dist$|build$|coverage$|vendor$)/;
const SAFE_DIR = /^[\w@.-]+(\/[\w@.-]+)*$/; // it becomes part of a workflow
const MAX_PACKAGES = 20;
const E2E_SCRIPTS = ["test:e2e", "e2e", "e2e:ci", "test:e2e:ci", "test"];
const E2E_TOOL = /\b(playwright)\s+test\b|\b(cypress)\s+run\b/;
const DATABASES = ["mongoose", "mongodb", "pg", "mysql2", "prisma", "@prisma/client", "sequelize", "typeorm", "knex", "redis", "ioredis"];

const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
const lockOf = (dir) => Object.keys(LOCKS).find((f) => fs.existsSync(path.join(dir, f)));

function packageJson(dir) {
  try {
    return readJson(path.join(dir, "package.json"));
  } catch {
    return null; // broken: nothing can be said about it
  }
}

const folders = (root, dir) => {
  try {
    return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).filter((e) => e.isDirectory() && !SKIP.test(e.name)).map((e) => (dir === "." ? e.name : `${dir}/${e.name}`));
  } catch {
    return [];
  }
};

// "apps/*" and "backend" are understood, which covers nearly every workspace.
function workspaceDirs(root, pkg) {
  const yaml = read(path.join(root, "pnpm-workspace.yaml")).match(/^packages:[ \t]*\r?\n((?:[ \t]*(?:-.*|#.*)?\r?\n?)*)/m)?.[1] || "";
  const listed = pkg?.workspaces?.packages || pkg?.workspaces;
  const globs = [...[...yaml.matchAll(/^\s*-\s*["']?([^"'#\r\n]+?)["']?\s*(?:#.*)?$/gm)].map((m) => m[1]), ...(Array.isArray(listed) ? listed : [])];
  return globs.filter((g) => typeof g === "string" && !g.startsWith("!")).flatMap((g) => {
    const dir = g.replace(/^\.\//, "").replace(/\/+$/, "");
    return /\/\*{1,2}$/.test(dir) ? folders(root, dir.replace(/\/\*+$/, "")) : [dir];
  });
}

function endToEnd(dir, pkg) {
  const script = E2E_SCRIPTS.find((s) => E2E_TOOL.test(pkg.scripts?.[s] || ""));
  if (!script) return null;
  const tool = pkg.scripts[script].match(E2E_TOOL).slice(1).find(Boolean);
  const config = ["ts", "js", "mts", "mjs", "cts", "cjs"].map((e) => read(path.join(dir, `playwright.config.${e}`))).find(Boolean) || "";
  return { script, tool, startsServer: tool === "playwright" && /^\s*webServer\s*:/m.test(config) };
}

// -> { packages: [{ dir, checks, e2e, install }], installs: [{ dir, pm, lock, version, berry }], others, notes }
export function inspectStack(root) {
  const main = packageJson(root);
  const notes = [];
  const members = new Set(workspaceDirs(root, main));
  const dirs = [...new Set([...(main ? ["."] : []), ...members, ...folders(root, ".")])].filter((d) => packageJson(path.join(root, d)));
  const usable = dirs.filter((d) => d === "." || SAFE_DIR.test(d));
  if (usable.length < dirs.length) notes.push("Jin folders ke naam mein space ya khaas huroof hain wo shamil nahi.");
  if (usable.length > MAX_PACKAGES) notes.push(`Sirf pehle ${MAX_PACKAGES} packages shamil hain.`);

  const installs = new Map();
  const installOf = (dir) => {
    const at = members.has(dir) && main ? "." : dir;
    if (!installs.has(at)) {
      const pkg = packageJson(path.join(root, at));
      const named = String(pkg.packageManager || "").match(/^(npm|pnpm|yarn|bun)@/)?.[1];
      const lock = lockOf(path.join(root, at));
      installs.set(at, {
        dir: at, lock, pm: named || LOCKS[lock] || "npm", pinned: Boolean(named),
        lockVersion: lock === "pnpm-lock.yaml" ? read(path.join(root, at, lock)).match(/^lockfileVersion:\s*['"]?(\d+)/m)?.[1] : undefined,
        berry: fs.existsSync(path.join(root, at, ".yarnrc.yml")), yarnPath: /^yarnPath:/m.test(read(path.join(root, at, ".yarnrc.yml"))),
      });
    }
    return installs.get(at);
  };
  const packages = usable.slice(0, MAX_PACKAGES).map((dir) => {
    const at = path.join(root, dir);
    const pkg = packageJson(at);
    const install = installOf(dir);
    const { checks } = detect(at, { packageManager: install.pm, only: "node" });
    const e2e = endToEnd(at, pkg);
    if (e2e?.script === "test") delete checks.test; // needs a browser and a running app
    const uses = { ...pkg.dependencies, ...pkg.devDependencies };
    return { dir, checks, e2e, install, databases: DATABASES.filter((d) => d in uses), engines: Boolean(pkg.engines?.node) };
  });
  return { packages, installs: [...installs.values()], others: detect(root).stack.filter((s) => s !== "node"), notes };
}
