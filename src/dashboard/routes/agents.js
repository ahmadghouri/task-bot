import { listAgents, listAgentSessions } from "../data/agents.js";

export const routes = [
  { method: "GET", path: "/api/agents", role: "viewer", numbers: ["page", "pageSize"], booleans: [], lists: [], handler: listAgents },
  { method: "GET", path: "/api/agent-sessions", role: "viewer", numbers: ["page", "pageSize"], booleans: [], lists: [], handler: listAgentSessions },
];
