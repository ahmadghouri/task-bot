import { getIntegrations } from "../data/integrations.js";

// About the whole installation, so for owners only.
export const routes = [
  { method: "GET", path: "/api/integrations", role: "owner", numbers: [], booleans: [], lists: [], handler: ({ projects }, params) => getIntegrations({ projects }, params) },
];
