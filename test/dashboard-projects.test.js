import assert from "node:assert/strict";
import { before, test } from "node:test";
import { getProject, listProjects } from "../src/dashboard/data/projects.js";
import { routes } from "../src/dashboard/routes/projects.js";
import { Project, TestRun } from "../src/models/index.js";
import { db } from "./support/harness.mjs";
import { addRun, addTask, newProject } from "./support/history.mjs";

before(db);

const see = (...projects) => ({ projects: projects.map((p) => p._id) });

test("list: sorted by name, paged, with counts and last activity", async () => {
  const [b, a, c] = [await newProject("beta"), await newProject("alpha"), await newProject("gamma")];
  await addTask(b, "One", [["2026-03-10T05:00:00Z", { to: "in_progress" }], ["2026-03-11T05:00:00Z", { note: "x" }]]);
  await addTask(b, "Two", [["2026-03-09T05:00:00Z", { to: "completed" }]]);
  const first = await listProjects(see(a, b, c), { pageSize: 2 });
  assert.deepEqual([first.items.map((p) => p.name), first.total, first.page, first.pageSize, first.truncated], [["alpha", "beta"], 3, 1, 2, false]);
  const [alpha, beta] = first.items;
  assert.deepEqual([beta.tasks.total, beta.tasks.active, beta.tasks.statuses.completed, beta.last_activity_at], [2, 1, 1, "2026-03-11T05:00:00.000Z"]);
  assert.deepEqual([alpha.tasks.total, alpha.last_activity_at, alpha.base_branch], [0, null, null]);
  assert.deepEqual((await listProjects(see(a, b, c), { page: 2, pageSize: 2 })).items.map((p) => p.name), ["gamma"]);
  assert.deepEqual((await listProjects(see(a, b, c), { search: "ALP" })).items.map((p) => p.name), ["alpha"]);
  assert.equal((await listProjects(see(a, b, c), { search: ".*" })).total, 0, "the search is plain text");
});

test("detail: configuration, checks as names, counts", async () => {
  const p = await Project.create({
    key: "github.com/owner/detail", name: "detail", base_branch: "develop", test_command: "npm test -- --secret-flag", protected_branches: ["main"],
    paths: ["C:/Users/someone/detail"], discord: { enabled: true },
  });
  const t = await addTask(p, "One", [["2026-03-10T05:00:00Z", { to: "review" }]]);
  await addRun(t, "2026-03-10T06:00:00Z", "lint", false);
  await addRun(t, "2026-03-10T07:00:00Z", "lint", true);
  const d = await getProject(see(p), { id: String(p._id) });
  assert.deepEqual([d.repo, d.repo_url, d.base_branch, d.protected_branches, d.discord_enabled], ["github.com/owner/detail", "https://github.com/owner/detail", "develop", ["main"], true]);
  assert.deepEqual([d.configured_checks, d.recorded_checks], [["test"], [{ name: "lint", last_run_at: "2026-03-10T07:00:00.000Z", last_passed: true }]]);
  assert.deepEqual([d.tasks.total, d.tasks.statuses.review, d.last_activity_at], [1, 1, "2026-03-10T05:00:00.000Z"]);
  assert.doesNotMatch(JSON.stringify(d), /npm test|secret-flag|someone|paths/);
  assert.deepEqual(JSON.parse(JSON.stringify(d)), d, "plain JSON");
});

test("results an agent only reports are not recorded checks and do not fill the window", async () => {
  const p = await newProject();
  const t = await addTask(p, "One", [["2026-03-10T05:00:00Z", { to: "in_progress" }]]);
  await addRun(t, "2026-03-10T06:00:00Z", "test", false);
  await TestRun.collection.insertMany(Array.from({ length: 201 }, (_, i) => ({ project: p._id, task: t._id, check: i ? "test" : "build", source: "reported", passed: true, created_at: new Date() })));
  const { recorded_checks } = await getProject(see(p), { id: String(p._id) });
  assert.deepEqual(recorded_checks, [{ name: "test", last_run_at: "2026-03-10T06:00:00.000Z", last_passed: false }]);
});

test("a local project never shows its folder", async () => {
  const p = await Project.create({ key: "local:C:/Users/someone/work", name: "work" });
  const d = await getProject(see(p), { id: String(p._id) });
  assert.deepEqual([d.repo, d.repo_url, d.configured_checks, d.recorded_checks], [null, null, [], []]);
  assert.doesNotMatch(JSON.stringify([d, await listProjects(see(p))]), /someone/);
});

test("another project looks like one that does not exist", async () => {
  const [mine, other] = [await newProject("mine"), await newProject("other")];
  const errors = [];
  for (const id of [String(other._id), "0".repeat(24)]) await getProject(see(mine), { id }).catch((e) => errors.push([e.code, e.message]));
  assert.equal(errors.length, 2);
  assert.deepEqual(errors[0], errors[1]);
  assert.equal(errors[0][0], "PROJECT_NOT_FOUND");
  assert.deepEqual((await listProjects(see(mine))).items.map((p) => p.name), ["mine"]);
  assert.deepEqual(await listProjects({ projects: [] }), { items: [], total: 0, page: 1, pageSize: 20, truncated: false });
  for (const fn of [listProjects, getProject]) await assert.rejects(fn({}, { id: String(mine._id) }), { code: "SCOPE_REQUIRED" });
});

test("bad params are refused", async () => {
  const p = await newProject();
  for (const bad of [{ page: 0 }, { pageSize: 101 }, { search: { $ne: "" } }, { search: "x".repeat(101) }, { sort: "name" }]) await assert.rejects(listProjects(see(p), bad), { code: "BAD_PARAMS" });
  for (const bad of [undefined, {}, { id: "x" }, { id: { $ne: null } }]) await assert.rejects(getProject(see(p), bad), { code: "BAD_PARAMS" });
});

test("routes: viewers can read, typed params reach the data", async () => {
  const [p, other] = [await newProject("routed"), await newProject("other")];
  const context = { ...see(p), actor: "dashboard:test" };
  const [list, detail] = routes;
  assert.deepEqual(routes.map((r) => [r.method, r.path, r.role]), [["GET", "/api/projects", "viewer"], ["GET", "/api/projects/:id", "viewer"]]);
  assert.deepEqual((await list.handler(context, { page: 1, pageSize: 5, search: "rout" })).items.map((x) => x.name), ["routed"]);
  assert.equal((await detail.handler(context, { id: String(p._id) })).name, "routed");
  await assert.rejects(detail.handler(context, { id: String(other._id) }), { code: "PROJECT_NOT_FOUND" });
});
