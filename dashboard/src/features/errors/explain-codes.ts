// Error codes of the MCP tools. The audit log keeps only the code, so this text is all there is to explain a failed call.
import type { Explanation } from "./types"

const CODES: Record<string, [meaning: string, next: string]> = {
  BASE_FETCH_FAILED: ["The base branch could not be fetched from the remote, so no issue was created.", "Check the network and repository access, then start the task again."],
  BASE_UNKNOWN: ["Task Bot does not know which branch to start from.", "Set base_branch in .taskbot.json."],
  BRANCH_DELETE_FAILED: ["The finished branch could not be deleted.", "Cleanup can be run again."],
  BRANCH_EXISTS: ["A branch for this issue already exists.", "Resume the task on that branch."],
  BRANCH_FAILED: ["The issue exists, but its branch could not be created.", "Start the task again. The same issue is used."],
  BRANCH_NOT_FOUND: ["The branch exists neither locally nor on the remote.", "Check the branch name."],
  CHECKOUT_FAILED: ["Git could not switch to the task branch.", "Fix what Git reported, then resume the task."],
  CLEANUP_BLOCKED: ["Cleanup was refused because something still needs attention. Nothing was removed.", "Resolve what blocks it, then run cleanup again."],
  CONFIG_INVALID: ["The project settings in .taskbot.json are not valid.", "Correct the file by hand."],
  CONFLICT_CHECK_FAILED: ["Task Bot could not check for merge conflicts.", "Finish the task again."],
  DIRTY_TREE: ["There were uncommitted changes.", "Commit or stash them, then run the tool again."],
  DUPLICATE_TASK: ["The same title, issue or branch already has an open task.", "Resume the open task instead."],
  GITHUB_SEARCH_FAILED: ["GitHub could not be searched for duplicates, so no issue was created.", "Start the task again."],
  GIT_FAILED: ["A Git command failed.", "Check the repository, then run the tool again."],
  HEAD_MOVED: ["A new commit was made while the checks were running.", "Run the tool again on the new commit."],
  INTERNAL: ["Task Bot hit an unexpected error.", "Run the tool again. If it keeps failing, it is probably a bug in Task Bot."],
  INVALID_TRANSITION: ["The task cannot move from its current status to the requested one.", "Check the task status first."],
  ISSUE_CREATE_FAILED: ["GitHub did not create the issue.", "Start the task again. Task Bot looks for an existing issue first."],
  ISSUE_FETCH_FAILED: ["The issue could not be read from GitHub.", "Check the issue number and repository access."],
  LOCKED: ["Another agent was doing the same work at that moment.", "Run the tool again a little later."],
  MERGE_CONFLICT: ["The branch conflicts with the base branch, so no pull request was made.", "Resolve the conflicts, then finish the task again."],
  MIGRATION_NEEDED: ["Old task records of this project are not in the database yet.", "Run the migration once."],
  NO_CHECKS: ["The project has no checks to run.", "Set up checks for the project."],
  NO_COMMITS: ["The branch has no new commits, so there was nothing to publish.", "Commit the work, then finish the task."],
  NO_TASK: ["The branch or number has no task.", "Start a task or resume an existing one."],
  PR_CREATE_FAILED: ["The branch was pushed, but GitHub did not create the pull request.", "Finish the task again. Task Bot looks for an existing pull request first."],
  PR_LOOKUP_FAILED: ["Task Bot could not check whether a pull request exists.", "Run the tool again."],
  PR_UPDATE_FAILED: ["The draft state of the pull request could not be changed.", "Finish the task again, or change it on GitHub."],
  PUSH_FAILED: ["The branch could not be pushed, also on the second try.", "Check repository access, then finish the task again."],
  STALE_TASK: ["Another agent changed the task at the same time.", "Check the task status, then run the tool again."],
  TASK_BLOCKED: ["The task is marked as blocked.", "Move it back to in progress once the block is gone."],
  TASK_NOT_OPEN: ["The task is not open for this step.", "Check the task status. A cancelled task must be reopened first."],
  TESTS_FAILED: ["One or more required checks failed, so no pull request was published.", "Fix the code, then finish the task again."],
  TEST_COMMAND_LOCKED: ["The project already has a different test command.", "Only a person can change it, in .taskbot.json."],
  WORKTREE_FAILED: ["The separate working folder could not be created.", "Start the task again. The same issue is used."],
  WORKTREE_LEFTOVER: ["The working folder was removed from Git, but some files are still there.", "Close programs that use the folder, then delete it by hand."],
  WORKTREE_MISSING: ["The working folder of the task no longer exists at its old place. Commits on the branch are not affected.", "Repair the worktree or resume the task."],
  WORKTREE_REMOVE_FAILED: ["The working folder could not be removed. The branch was left as it was.", "Run cleanup again."],
}

export function explainCode(code: string | null): Explanation {
  const known = code ? CODES[code] : undefined
  if (known) return { meaning: known[0], next: known[1] }
  return { meaning: code ? "There is no description for this code yet." : "No error code was recorded.", next: "Open the task to see what happened around that time." }
}
