// Picks the few fields that are needed out of a GitHub payload. Everything else is dropped here.
import { projectKey } from "../services/projects.js";

const text = (v) => (typeof v === "string" && v ? v.slice(0, 500) : undefined);
const date = (v) => (typeof v === "string" && !isNaN(new Date(v)) ? new Date(v) : undefined);

// A PR from a fork can use the branch name of one of our tasks.
const fromFork = (pr, repo) => pr.head?.repo?.id !== repo.id;

const pullRequest = ({ pull_request: pr, repository }) =>
  fromFork(pr, repository) ? null : { branch: text(pr.head.ref), sha: text(pr.head.sha), pr_url: text(pr.html_url), at: date(pr.updated_at) };

const EVENTS = {
  pull_request: { actions: ["opened", "closed", "reopened", "converted_to_draft", "ready_for_review", "synchronize"], read: pullRequest },
  pull_request_review: { actions: ["submitted", "dismissed"], read: (p) => (p.review?.state === "commented" ? null : pullRequest(p)) },
  issues: { actions: ["closed", "reopened"], read: ({ issue }) => ({ issue: Number(issue.number), at: date(issue.updated_at) }) },
  check_suite: { actions: ["completed"], read: ({ check_suite: s }) => ({ branch: text(s.head_branch), sha: text(s.head_sha) }) },
  check_run: { actions: ["completed"], read: ({ check_run: r }) => ({ branch: text(r.check_suite?.head_branch), sha: text(r.head_sha) }) },
};

// -> fields for WebhookEvent, or null when the event is of no use to the bot
export function parseEvent(event, payload) {
  const kind = Object.hasOwn(EVENTS, event) && EVENTS[event];
  const url = text(payload?.repository?.clone_url);
  if (!kind || !url || !kind.actions.includes(payload.action)) return null;
  const fields = kind.read(payload);
  return fields && (fields.branch || fields.issue) ? { event, action: payload.action, repo: projectKey(url, ""), ...fields } : null;
}
