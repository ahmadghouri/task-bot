import { getLesson, listLessons, updateLesson } from "../data/lessons.js";

export const routes = [
  { method: "GET", path: "/api/lessons", role: "owner", numbers: ["page", "pageSize"], booleans: [], lists: [], handler: listLessons },
  { method: "GET", path: "/api/lessons/:id", role: "owner", numbers: [], booleans: [], lists: [], handler: getLesson },
  { method: "PATCH", path: "/api/lessons/:id", role: "owner", numbers: [], booleans: [], lists: [], handler: updateLesson },
];
