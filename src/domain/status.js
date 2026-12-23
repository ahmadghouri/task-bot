// Task state machine. Every status change goes through canMove().
const NEXT = {
  backlog: ["planning", "in_progress", "cancelled"],
  planning: ["backlog", "in_progress", "blocked", "cancelled"],
  in_progress: ["testing", "review", "blocked", "merged", "cancelled"],
  testing: ["testing_failed", "in_progress", "review", "blocked", "merged", "cancelled"],
  testing_failed: ["testing", "in_progress", "blocked", "merged", "cancelled"],
  blocked: ["planning", "in_progress", "merged", "cancelled"],
  review: ["testing", "in_progress", "blocked", "merged", "cancelled"],
  merged: ["completed"],
  completed: [],
  cancelled: ["in_progress"], // only through resume_task with reopen
};

export const STATUSES = Object.keys(NEXT);
export const canMove = (from, to) => Boolean(NEXT[from]?.includes(to));
export const isActive = (status) => !["merged", "completed", "cancelled"].includes(status);
