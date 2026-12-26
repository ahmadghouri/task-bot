// Says in one sentence what happens next with a task, and who has to act.
export type NextStep = { who: "you" | "agent" | "nobody"; text: string }

// What the user says to an agent; the next_task tool answers to it.
export const NEXT_TASK_PHRASE = "agla task uthao"

type Input = {
  status: string | null
  pr_url?: string | null
  review?: string | null
  reason?: string | null
  ci_waiting?: string | null // why not to merge yet (mergeBlocker on the server): "agent_review" or a CI state
}

const you = (text: string): NextStep => ({ who: "you", text })
const agent = (text: string): NextStep => ({ who: "agent", text })
const nobody = (text: string): NextStep => ({ who: "nobody", text })

function ciStep(state: string): NextStep {
  switch (state) {
    case "agent_review":
      return you(
        "The agent review asked for changes. Ask the agent to continue."
      )
    case "failed":
      return you("CI failed. Ask the agent to fix it before you merge.")
    case "pending":
      return agent("CI has not finished. You can merge after it passes.")
    case "none":
      return you("There is no CI result yet. Merge only after CI passed.")
    default:
      return you(
        "GitHub did not say if CI passed. Check it on the pull request."
      )
  }
}

export function nextStep({
  status,
  pr_url,
  review,
  reason,
  ci_waiting,
}: Input): NextStep {
  switch (status) {
    case "review":
      if (review === "changes_requested")
        return you("Changes were requested. Ask the agent to continue.")
      if (ci_waiting) return ciStep(ci_waiting)
      return you(
        pr_url
          ? "Check the pull request and merge it."
          : "Check the work on GitHub."
      )
    case "blocked":
      return you(reason ? `Blocked: ${reason}` : "Blocked. Help the agent.")
    case "testing_failed":
      return you("Tests failed. Ask the agent to fix them.")
    case "testing":
      return agent("Checks are running.")
    case "in_progress":
      return agent("The agent is working on it.")
    case "planning":
      return agent("The agent is getting started.")
    case "backlog":
      return nobody(
        `Waiting in line. To start it, open Claude in the project and say: ${NEXT_TASK_PHRASE}`
      )
    case "merged":
      return nobody("Merged. The issue is still open.")
    case "completed":
      return nobody("Done.")
    case "cancelled":
      return nobody("Cancelled.")
    default:
      return nobody("Unknown.")
  }
}
