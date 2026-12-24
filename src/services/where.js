// How to ask GitHub about a project without being in its folder.
export const whereOf = (project, task) => (project.key.startsWith("local:") ? { cwd: task.worktree || project.paths?.[0] } : { repo: project.key });
