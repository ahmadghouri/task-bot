import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { findException, qualityConfig } from "../src/quality/config.js";
import { parseCounts } from "../src/quality/counts.js";
import { detect } from "../src/quality/detect.js";

function project(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "taskbot-detect-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), typeof body === "string" ? body : JSON.stringify(body));
  }
  return dir;
}
const node = (t, scripts, files = {}, pkg = {}) => detect(project(t, { "package.json": { scripts, ...pkg }, ...files })).checks;

test("detect: node scripts with the right package manager", (t) => {
  const scripts = { test: "node --test", lint: "eslint .", "type-check": "tsc -p .", build: "vite build" };
  assert.deepEqual(node(t, scripts), { lint: "npm run lint", typecheck: "npm run type-check", test: "npm test", build: "npm run build" });
  assert.equal(node(t, scripts, { "pnpm-lock.yaml": "" }).test, "pnpm run test");
  assert.equal(node(t, scripts, { "yarn.lock": "" }).lint, "yarn run lint");
  assert.equal(node(t, scripts, { "bun.lock": "" }).test, "bun run test");
  assert.equal(node(t, scripts, { "yarn.lock": "" }, { packageManager: "pnpm@9.1.0" }).lint, "pnpm run lint", "packageManager wins over a stray lockfile");
});
test("detect: tsc fallback needs tsconfig and the dependency", (t) => {
  const ts = { devDependencies: { typescript: "^5" } };
  assert.equal(node(t, {}, { "tsconfig.json": "{}" }, ts).typecheck, "npx tsc --noEmit");
  assert.equal(node(t, {}, { "tsconfig.json": "{}", "pnpm-lock.yaml": "" }, ts).typecheck, "pnpm exec tsc --noEmit");
  assert.equal(node(t, {}, { "tsconfig.json": "{}" }).typecheck, undefined);
  assert.equal(node(t, {}, {}, ts).typecheck, undefined);
  assert.equal(node(t, {}, { "tsconfig.json": '{ "files": [], "references": [{ "path": "./app" }] }' }, ts).typecheck, undefined, "would check nothing");
});
test("detect: default, watch and autofix scripts are not proposed", (t) => {
  assert.deepEqual(node(t, { test: 'echo "Error: no test specified" && exit 1' }), {});
  for (const s of ["jest --watch", "jest --watchAll", "vitest watch", "node --test --watch", "ng test", "jest -u"]) assert.equal(node(t, { test: s }).test, undefined, s);
  for (const s of ["vitest", "jest --watchAll=false", "ng test --watch=false", "npm run unit -w api"]) assert.equal(node(t, { test: s }).test, "npm test", s);
  assert.equal(node(t, { test: "vitest --watch", "test:ci": "vitest run" }).test, "npm run test:ci");
  for (const s of ["eslint . --fix", "prettier --write .", "prettier -w .", "biome check --apply"]) assert.equal(node(t, { lint: s }).lint, undefined, s);
  assert.equal(node(t, { lint: "npm run fixer", fixer: "eslint --fix ." }).lint, undefined, "hidden behind another script");
  assert.equal(node(t, { prelint: "eslint --fix .", lint: "eslint ." }).lint, undefined, "hidden in a pre script");
  assert.equal(node(t, { lint: "eslint --fix .", "lint:check": "eslint ." }).lint, "npm run lint:check");
});
test("detect: python only when configured, go, rust, mixed, empty, broken", (t) => {
  const at = (files) => detect(project(t, files));
  assert.deepEqual(at({ "requirements.txt": "ruff\nmypy" }), { stack: ["python"], checks: {} });
  assert.deepEqual(at({ "pyproject.toml": "[tool.pytest.ini_options]\n\n[tool.ruff]\nfix = true\n\n[tool.mypy]\nstrict = true\n" }).checks, { lint: "ruff check --no-fix .", typecheck: "mypy .", test: "pytest" });
  assert.deepEqual(at({ "pyproject.toml": '[tool.mypy]\nfiles = ["src"]\n', "uv.lock": "" }).checks, { typecheck: "uv run mypy" });
  assert.equal(at({ "go.mod": "module x" }).checks.test, "go test ./...");
  assert.deepEqual(at({ "Cargo.toml": "" }).checks, { typecheck: "cargo check", test: "cargo test", build: "cargo build" });
  const mixed = at({ "package.json": { scripts: { test: "jest" } }, "go.mod": "module x" });
  assert.deepEqual(mixed.stack, ["node", "go"]);
  assert.equal(mixed.checks.test, "npm test && go test ./...");
  assert.deepEqual(at({}), { stack: [], checks: {} });
  assert.deepEqual(at({ "package.json": "{oops" }), { stack: ["node"], checks: {} });
});

test("config: old test_command works, order is fixed, mistakes are errors", () => {
  assert.deepEqual(qualityConfig({ test_command: "npm test" }).checks, { test: "npm test" });
  assert.deepEqual(Object.keys(qualityConfig({ checks: { build: "b", test: "t", typecheck: "y", lint: "l" } }).checks), ["lint", "typecheck", "test", "build"]);
  const allow = (over) => ({ allow_failures: [{ check: "lint", reason: "r", until: "2030-01-31", ...over }] });
  assert.equal(qualityConfig(allow()).allow_failures.length, 1);
  const bad = [
    { checks: [] }, { checks: null }, { checks: { linter: "x" } }, { checks: { lint: "" } }, { checks: { lint: 5 } }, { test_command: 5 },
    { test_command: "a", checks: { test: "b" } }, { setup_command: "" }, { allow_failures: {} }, { allow_failures: [null] },
    allow({ check: "x" }), allow({ reason: " " }), allow({ reason: undefined }), allow({ until: undefined }), allow({ until: "2026-02-30" }), allow({ until: "31-01-2030" }), allow({ until: "2030-1-1" }),
  ];
  for (const cfg of bad) assert.throws(() => qualityConfig(cfg), { code: "CONFIG_INVALID" }, JSON.stringify(cfg));
});
test("config: an exception counts up to and including its last day", () => {
  const list = [{ check: "lint", reason: "r", until: "2030-01-31" }];
  assert.ok(findException(list, "lint", "2030-01-31").exception);
  assert.deepEqual(findException(list, "lint", "2030-02-01"), { exception: undefined, expired: "2030-01-31" });
  assert.equal(findException(list, "test", "2030-01-01").exception, undefined);
});

test("counts: real node:test output, spec and TAP", (t) => {
  const dir = project(t, { "a.test.mjs": 'import { test } from "node:test"; test("a", () => {}); test("b", () => {}); test("c", () => { throw 1; });' });
  const env = { ...process.env, FORCE_COLOR: "1" };
  delete env.NODE_TEST_CONTEXT; // set because this file itself runs under node:test
  for (const reporter of ["spec", "tap"]) {
    const r = spawnSync(process.execPath, ["--test", `--test-reporter=${reporter}`, "a.test.mjs"], { cwd: dir, env });
    assert.deepEqual(parseCounts(r.stdout.toString()), { passed: 2, failed: 1 }, r.stdout.toString());
  }
});
test("counts: jest, vitest, pytest; otherwise unset", () => {
  assert.deepEqual(parseCounts("Test Suites: 1 failed, 2 passed, 3 total\nTests:       1 failed, 2 skipped, 7 passed, 10 total\nSnapshots:   0 total\r\n"), { passed: 7, failed: 1 });
  assert.deepEqual(parseCounts("\x1b[2m Test Files \x1b[22m \x1b[32m2 passed\x1b[39m (2)\n\x1b[2m      Tests \x1b[22m \x1b[31m1 failed\x1b[39m | \x1b[32m5 passed\x1b[39m (6)\n"), { passed: 5, failed: 1 });
  assert.deepEqual(parseCounts("===== 1 failed, 2 passed, 1 xfailed, 3 warnings in 0.12s ====="), { passed: 2, failed: 1 });
  assert.deepEqual(parseCounts("2 passed, 1 error in 65.10s (0:01:05)"), { passed: 2, failed: 1 });
  for (const s of ["", "12 passed", "all 3 tests passed", "no tests ran in 0.01s", "3 passed in 0.10s\n4 passed in 0.20s"]) assert.equal(parseCounts(s), null, s);
});
