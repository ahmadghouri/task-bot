// Which subtasks an agent can start on now.
const RANK = { high: 0, medium: 1, low: 2 };
const same = (a, b) => String(a) === String(b);

export const isDone = (task) => ["merged", "completed"].includes(task?.status);
export const isOpen = (task) => Boolean(task?.active) && !["backlog", "planning"].includes(task.status);
export const isStartable = (task) => Boolean(task.active) && ["in_progress", "testing_failed"].includes(task.status) && !task.pr_url;

// `review` is not enough: a new branch starts from origin/<base>, where the work arrives with the merge.
// A dependency that no longer exists stays in the list as { missing: true }, so it never counts as done.
export const openDependencies = (task, tasks) =>
  (task.depends_on || []).map((id) => tasks.find((t) => same(t._id, id)) || { missing: true }).filter((d) => !isDone(d));

// A task also waits for its own subtasks.
export const waitsFor = (task, tasks) => [...openDependencies(task, tasks), ...tasks.filter((t) => t.active && t.parent && same(t.parent, task._id))];

// Tasks in a dependency cycle all wait for each other, so none of them is ever ready.
export const readySubtasks = (tasks) =>
  tasks
    .filter((t) => t.parent && isStartable(t) && !waitsFor(t, tasks).length)
    .sort((a, b) => (RANK[a.priority] ?? 1) - (RANK[b.priority] ?? 1) || a.number - b.number);
