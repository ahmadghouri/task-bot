// The real routes over HTTP on the demo data: every address the pages use, for every role.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { loadRoutes } from "../src/dashboard/server/areas.js";
import { Incident, Lesson, Task, TestRun } from "../src/models/index.js";
import { seed } from "../scripts/seed/data.js";
import { startDashboard } from "./support/dashboard.mjs";
import { db } from "./support/harness.mjs";

let shop, billing, routes;
before(async () => {
  await db();
  [shop, billing] = await seed();
  routes = await loadRoutes();
});

const needed = { "/api/reports": "?kind=daily", "/api/board/column": "?status=review", "/api/errors/calls": "?code=CHECKS_FAILED" };
async function idFor(path, project) {
  if (path.startsWith("/api/tasks/")) return (await Task.findOne({ project: project._id, status: "merged" }).lean())._id;
  if (path.startsWith("/api/test-runs/")) return (await TestRun.findOne({ project: project._id }).lean())._id;
  if (path.startsWith("/api/incidents/")) return (await Incident.findOne({ project: project._id }).lean())._id;
  if (path.startsWith("/api/lessons/")) return (await Lesson.findOne({ project: project._id }).lean())._id;
  return project._id;
}
const address = async (route, project) => route.path.replace(":id", await idFor(route.path, project)) + (needed[route.path] ?? "");

test("every page route answers an owner, and its role holds for the others", async (t) => {
  const d = await startDashboard(t, { routes });
  for (const role of ["owner", "member", "viewer"]) {
    const b = await d.signedIn(role, { projects: [shop._id] });
    for (const route of routes.filter((r) => r.method === "GET")) {
      const res = await b.get(await address(route, shop));
      const want = route.role === "owner" && role !== "owner" ? 403 : 200;
      assert.equal(res.status, want, `${role} ${route.path}: ${res.text.slice(0, 300)}`);
    }
  }
});

test("a viewer of one project finds nothing of the other one", async (t) => {
  const d = await startDashboard(t, { routes });
  const b = await d.signedIn("viewer", { projects: [shop._id] });
  const hidden = [String(billing._id), "example/billing", ...(await Task.find({ project: billing._id }).select("_id").lean()).map((x) => String(x._id))];
  for (const route of routes.filter((r) => r.method === "GET" && r.role !== "owner")) {
    const own = await b.get(await address(route, shop));
    for (const text of hidden) assert.ok(!own.text.includes(text), `${route.path} shows ${text}`);
    if (route.path.includes(":id")) assert.equal((await b.get(await address(route, billing))).status, 404, route.path);
  }
});
