// One task's page: main facts and its three lists.
import { taskDetail, taskHistory, taskMemory, taskTestRuns } from "../data/task-detail.js";

const get = (path, numbers, query) => ({
  method: "GET", path, role: "viewer", numbers, booleans: [], lists: [],
  handler: ({ projects }, params) => query({ projects }, params),
});
const paging = ["page", "pageSize"];

export const routes = [
  get("/api/tasks/:id", [], taskDetail),
  get("/api/tasks/:id/history", paging, taskHistory),
  get("/api/tasks/:id/test-runs", paging, taskTestRuns),
  get("/api/tasks/:id/memory", paging, taskMemory),
];
