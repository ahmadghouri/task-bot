import { getAnalyticsSeries, getTaskBreakdown } from "../data/analytics.js";

export const routes = [
  { method: "GET", path: "/api/analytics/series", role: "viewer", numbers: [], booleans: [], lists: [], handler: getAnalyticsSeries },
  { method: "GET", path: "/api/analytics/breakdown", role: "viewer", numbers: [], booleans: [], lists: [], handler: getTaskBreakdown },
];
