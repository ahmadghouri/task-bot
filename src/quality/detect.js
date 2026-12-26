// Proposes check commands from project files. Only reads the given folder, runs nothing.
import fs from "node:fs";
import path from "node:path";
import { readJson } from "../util.js";
import { CHECKS } from "./config.js";

const SCRIPT_NAMES = {
  lint: ["lint", "lint:check", "lint:ci"],
  typecheck: ["typecheck", "type-check", "tsc"],
  test: ["test", "test:ci", "test:run"],
  build: ["build"],
};
const WATCH = [
  /--watch(?:All)?\b(?![= ]false)/,
  /\b(?:nodemon|chokidar|watchexec)\b|\bvitest\s+(?:watch|dev)\b/,
  /\b(?:tsc|tsup|webpack|rollup|mocha|ava|babel)\b[^&|;]*\s-w\b/, // elsewhere -w can mean "workspace"
  /\bng\s+test\b(?![^&|;]*(?:--watch[= ]false|--no-watch))/,
];
// Snapshot updates count too: they make a failing test pass.
const AUTOFIX = [/--(?:fix|write|apply|apply-unsafe)(?![\w-])/, /\bprettier\b[^&|;]*\s-w\b/, /\b(?:jest|vitest|react-scripts test)\b[^&|;]*\s(?:-u|--update|--updateSnapshot)\b/];
const RUNS_SCRIPT = /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+|run-script\s+)?([\w:.-]+)/g;

function reader(dir) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  const text = (f) => (has(f) ? fs.readFileSync(path.join(dir, f), "utf8") : "");
  return { has, text };
}

function packageManager(pkg, has, inherited) {
  const named = String(pkg.packageManager || "").match(/^(npm|pnpm|yarn|bun)@/)?.[1];
  if (named) return named;
  if (has("pnpm-lock.yaml")) return "pnpm";
  if (has("yarn.lock")) return "yarn";
  if (has("bun.lock") || has("bun.lockb")) return "bun";
  return inherited || "npm";
}

// Follows "npm run other" and pre/post scripts, so a fixer cannot hide behind another name.
function isSafe(scripts, name, seen = new Set()) {
  if (seen.has(name)) return true;
  seen.add(name);
  const body = scripts[name];
  if ([...WATCH, ...AUTOFIX].some((re) => re.test(body))) return false;
  const next = [`pre${name}`, `post${name}`, ...[...body.matchAll(RUNS_SCRIPT)].map((m) => m[1])];
  return next.every((n) => typeof scripts[n] !== "string" || isSafe(scripts, n, seen));
}

// A "solution" tsconfig lists no files itself, so plain tsc would pass without checking anything.
const checksNothing = (tsconfig) => /"references"\s*:/.test(tsconfig) && /"files"\s*:\s*\[\s*\]/.test(tsconfig);

function node(dir, { has, text }, inherited) {
  if (!has("package.json")) return null;
  let pkg;
  try {
    pkg = readJson(path.join(dir, "package.json")) || {};
  } catch {
    return {}; // broken package.json: nothing can be proposed
  }
  const scripts = pkg.scripts || {};
  const pm = packageManager(pkg, has, inherited);
  const usable = (n) => typeof scripts[n] === "string" && scripts[n].trim() && !/no test specified/i.test(scripts[n]) && isSafe(scripts, n);
  const out = {};
  for (const check of CHECKS) {
    const script = SCRIPT_NAMES[check].find(usable);
    if (script) out[check] = pm === "npm" && script === "test" ? "npm test" : `${pm} run ${script}`;
  }
  const typescript = pkg.dependencies?.typescript || pkg.devDependencies?.typescript;
  if (!out.typecheck && typescript && has("tsconfig.json") && !checksNothing(text("tsconfig.json"))) {
    const exec = { npm: "npx", pnpm: "pnpm exec", yarn: "yarn run", bun: "bunx" }[pm];
    out.typecheck = `${exec} tsc --noEmit`;
  }
  return out;
}

function python(dir, { has, text }) {
  if (!["pyproject.toml", "setup.py", "setup.cfg", "requirements.txt", "Pipfile", "pytest.ini", "tox.ini"].some(has)) return null;
  const pyproject = text("pyproject.toml");
  const setupCfg = text("setup.cfg");
  const prefix = has("uv.lock") ? "uv run " : has("poetry.lock") ? "poetry run " : "";
  const out = {};
  if (["pytest.ini", "conftest.py", "tests/conftest.py"].some(has) || /^\[tool\.pytest\b/m.test(pyproject) || /^\[tool:pytest\]/m.test(setupCfg) || /^\[pytest\]/m.test(text("tox.ini")))
    out.test = `${prefix}pytest`;
  // --no-fix: the project's config may turn fixing on
  if (has("ruff.toml") || has(".ruff.toml") || /^\[tool\.ruff\b/m.test(pyproject)) out.lint = `${prefix}ruff check --no-fix .`;
  const mypy = [text("mypy.ini"), text(".mypy.ini"), setupCfg, pyproject].map((t) => t.match(/^\[(?:tool\.)?mypy\][^\n]*\n?((?:(?!\[).*\n?)*)/m)).find(Boolean);
  if (mypy) out.typecheck = `${prefix}mypy${/^\s*(?:files|packages|modules)\s*=/m.test(mypy[1]) ? "" : " ."}`;
  return out;
}

function go(dir, { has }) {
  if (!has("go.mod")) return null;
  const linter = [".golangci.yml", ".golangci.yaml", ".golangci.toml", ".golangci.json"].some(has);
  // -o null device: a single main package would otherwise leave a binary in the repo
  const nowhere = process.platform === "win32" ? "NUL" : "/dev/null";
  return { lint: linter ? "golangci-lint run" : "go vet ./...", test: "go test ./...", build: `go build -o ${nowhere} ./...` };
}

function rust(dir, { has }) {
  if (!has("Cargo.toml")) return null;
  const clippy = has("clippy.toml") || has(".clippy.toml");
  return { ...(clippy && { lint: "cargo clippy -- -D warnings" }), typecheck: "cargo check", test: "cargo test", build: "cargo build" };
}

// packageManager: used by a workspace member, which has no lockfile of its own. only: a single stack.
export function detect(dir, { packageManager: inherited, only } = {}) {
  const files = reader(dir);
  const found = Object.entries({ node, python, go, rust }).filter(([name]) => !only || name === only).map(([name, fn]) => [name, fn(dir, files, inherited)]).filter(([, checks]) => checks);
  const checks = {};
  for (const c of CHECKS) {
    const commands = found.map(([, f]) => f[c]).filter(Boolean); // a mixed repo runs all of them
    if (commands.length) checks[c] = commands.join(" && ");
  }
  return { stack: found.map(([name]) => name), checks };
}
