import { listIssues, listPullRequests } from "../data/pulls.js";

const list = { method: "GET", role: "viewer", numbers: ["page", "pageSize", "number"], booleans: [], lists: [] };

export const routes = [
  { ...list, path: "/api/issues", handler: ({ projects }, params) => listIssues({ projects }, params) },
  { ...list, path: "/api/pull-requests", handler: ({ projects }, params) => listPullRequests({ projects }, params) },
];
