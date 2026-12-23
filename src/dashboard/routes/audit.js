import { listAudit } from "../data/audit.js";

export const routes = [
  { method: "GET", path: "/api/audit", role: "owner", numbers: ["page", "pageSize"], booleans: ["ok"], lists: [], handler: listAudit },
];
