import { getOverview, listActivity } from "../data/overview.js";

export const routes = [
  { method: "GET", path: "/api/overview", role: "viewer", numbers: ["staleDays", "limit"], booleans: [], lists: [], handler: getOverview },
  { method: "GET", path: "/api/activity", role: "viewer", numbers: ["page", "pageSize"], booleans: [], lists: [], handler: listActivity },
];
