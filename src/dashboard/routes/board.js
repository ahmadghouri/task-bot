// Read-only Kanban board. Every role may see it, limited to the projects of the user.
import { getBoard, getBoardColumn, getBoardOptions } from "../data/board.js";

const get = (path, numbers, load) => ({
  method: "GET", path, role: "viewer", numbers, booleans: [], lists: [],
  handler: async ({ projects }, params) => load({ projects }, params),
});

export const routes = [
  get("/api/board", ["closedDays", "pageSize"], getBoard),
  get("/api/board/column", ["closedDays", "page", "pageSize"], getBoardColumn),
  get("/api/board/options", [], getBoardOptions),
];
