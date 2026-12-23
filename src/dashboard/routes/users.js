import { listUsers, updateUser } from "../data/users.js";

export const routes = [
  { method: "GET", path: "/api/users", role: "owner", numbers: ["page", "pageSize"], booleans: [], lists: [], handler: listUsers },
  { method: "PATCH", path: "/api/users/:id", role: "owner", numbers: [], booleans: [], lists: [], handler: updateUser },
];
