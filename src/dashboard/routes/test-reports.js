import { checkPassRates, getTestRun, listTestRuns } from "../data/test-reports.js";

const read = { method: "GET", role: "viewer", numbers: [], booleans: [], lists: [] };

export const routes = [
  { ...read, path: "/api/test-runs", numbers: ["page", "pageSize"], handler: ({ projects }, params) => listTestRuns({ projects }, params) },
  { ...read, path: "/api/test-runs/:id", handler: ({ projects }, params) => getTestRun({ projects }, params) },
  { ...read, path: "/api/check-rates", handler: ({ projects }, params) => checkPassRates({ projects }, params) },
];
