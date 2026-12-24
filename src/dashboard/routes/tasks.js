// The task table. Every role may see it, limited to the projects of the user.
import { createNewTask } from "../data/new-task.js";
import { listTasks } from "../data/tasks.js";

export const routes = [{
  method: "GET", path: "/api/tasks", role: "viewer", numbers: ["page", "pageSize"], booleans: [], lists: [],
  handler: async ({ projects }, params) => listTasks({ projects }, params),
}, {
  method: "POST", path: "/api/tasks", role: "owner", numbers: [], booleans: [], lists: [], handler: createNewTask,
}];
