import { getProject, listProjects } from "../data/projects.js";

export const routes = [
  { method: "GET", path: "/api/projects", role: "viewer", numbers: ["page", "pageSize"], booleans: [], lists: [], handler: listProjects },
  { method: "GET", path: "/api/projects/:id", role: "viewer", numbers: [], booleans: [], lists: [], handler: getProject },
];
