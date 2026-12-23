// Daily and weekly report. Only `projects` is passed on, so the current time always comes from the server clock.
import { getReport } from "../data/reports.js";

export const routes = [{
  method: "GET", path: "/api/reports", role: "viewer", numbers: [], booleans: [], lists: [],
  handler: async ({ projects }, params) => getReport({ projects }, params),
}];
