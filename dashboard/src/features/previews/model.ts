// Turns the state of a preview into what the screen shows.
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleXIcon,
  ClockIcon,
  OctagonAlertIcon,
} from "lucide-react"

import type { Look } from "@/lib/status"

import type { Preview } from "./types"

const PHASES: Record<string, string> = {
  setup: "Installing",
  services: "Starting the app",
  links: "Creating links",
}

export function lookOfPreview(preview: Preview): Look {
  if (preview.attention)
    return {
      label: "Needs your help",
      variant: "destructive",
      icon: OctagonAlertIcon,
    }
  if (preview.stopping)
    return { label: "Stopping", variant: "outline", icon: ClockIcon }
  switch (preview.state) {
    case "requested":
      return { label: "Waiting to start", variant: "outline", icon: ClockIcon }
    case "starting":
      return {
        label: PHASES[preview.phase ?? ""] ?? "Starting",
        variant: "outline",
        icon: ClockIcon,
      }
    case "running":
      return { label: "Running", variant: "secondary", icon: CircleCheckIcon }
    case "failed":
      return { label: "Failed", variant: "destructive", icon: CircleXIcon }
    default:
      return { label: "Stopped", variant: "outline", icon: CircleDashedIcon }
  }
}

const onThisComputer = () =>
  /^(localhost|127\.0\.0\.1|\[::1\])$/.test(window.location.hostname)

// The link that works on the device this page is open on.
export const linkFor = (preview: Preview) =>
  preview.state !== "running" || preview.stopping
    ? null
    : onThisComputer()
      ? preview.urls.local
      : (preview.urls.phone ?? preview.urls.public)

// What the owner can do about it. Codes come from src/preview and src/services/previews.js.
const REASONS: Record<string, string> = {
  STOP_REQUESTED: "You stopped it.",
  IDLE: "Nobody used it for a while, so it was stopped.",
  MAX_TIME: "It reached its longest running time.",
  TASK_ENDED: "The task or its pull request has ended.",
  SUPERVISOR_CLOSED: "The dashboard was closed.",
  SUPERVISOR_DIED:
    "The preview process stopped unexpectedly. Everything was cleaned up; you can start it again.",
  NOT_PICKED_UP:
    "The preview process did not start. Look at the terminal of the dashboard.",
  DB_LOST: "The connection to the database was lost.",
  LEASE_LOST: "Another preview process took over.",
  PREVIEW_NEEDS_WORKTREE:
    "This task has no folder of its own. A preview never runs in your main folder. Ask the agent to start the task with a worktree.",
  PREVIEW_WRONG_BRANCH: "The task's folder has another branch checked out.",
  PREVIEW_DIRTY:
    "The task's folder has changes that are not committed. A preview always shows one known commit, so the agent has to commit first.",
  PREVIEW_TASK_ENDED: "This task has ended, so there is nothing to preview.",
  PREVIEW_CHANGED:
    "The commit or the settings changed in the meantime. Check them again, then start.",
  PREVIEW_EXISTS: "A preview of this task is already running.",
  PREVIEW_LIMIT: "Too many previews are running. Stop one of them first.",
  PREVIEW_PUBLIC_OFF: "Public links are not allowed for this project.",
  PREVIEW_SETUP_FAILED: "The setup command failed. See the log below.",
  PREVIEW_NOT_READY:
    "The app did not answer in time. Its command must use the port it is given.",
  PREVIEW_SERVICE_EXITED: "The app stopped by itself. See the log below.",
  PREVIEW_PORT_TAKEN: "Another program took the app's port. Start it again.",
  PREVIEW_PORT_BUSY: "Another program uses the port of the preview.",
  PREVIEW_EXPOSED:
    "The app was open to your whole network, so it was stopped. Set its host to 127.0.0.1.",
  PREVIEW_TUNNEL_MISSING:
    "cloudflared is not installed on the computer, so there is no public link.",
  PREVIEW_TUNNEL_FAILED: "The public link broke. See the log below.",
}

export const reasonText = (code: string | null, message: string | null) =>
  (code && REASONS[code]) || message || "No reason was recorded."
