import { getIncident, listIncidents, updateIncident } from "../data/incidents.js";

const route = (method, path, role, numbers, handler) => ({ method, path, role, numbers, booleans: [], lists: [], handler });

export const routes = [
  route("GET", "/api/incidents", "viewer", ["page", "pageSize"], listIncidents),
  route("GET", "/api/incidents/:id", "viewer", [], getIncident),
  route("PATCH", "/api/incidents/:id", "owner", [], updateIncident),
];
