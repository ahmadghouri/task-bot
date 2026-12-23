import { formatNumber } from "@/lib/format"

import type { Counts, Origin, TestRun } from "./types"

const CHECK_LABELS: Record<string, string> = {
  lint: "Lint",
  typecheck: "Typecheck",
  test: "Test",
  build: "Build",
}

export const checkLabel = (check: string) => CHECK_LABELS[check] ?? check

export const CHECK_OPTIONS = Object.entries(CHECK_LABELS).map(
  ([value, label]) => ({ value, label })
)

export const RESULT_OPTIONS = [
  { value: "passed", label: "Passed" },
  { value: "failed", label: "Failed" },
]

export const ORIGIN_TEXT: Record<Origin, { title: string; text: string }> = {
  project_check: {
    title: "Project check",
    text: "Task Bot ran the project's own command.",
  },
  agent_command: {
    title: "Agent command",
    text: "Task Bot ran a command chosen by the agent. It may not cover the project's real check.",
  },
  reported: {
    title: "Reported by agent",
    text: "An agent claimed this result. Task Bot ran nothing.",
  },
}

export const ORIGIN_OPTIONS = Object.entries(ORIGIN_TEXT).map(
  ([value, { title }]) => ({ value, label: title })
)

export function countsText({ runs, passed, failed }: Counts) {
  const unknown = runs - passed - failed
  return [
    `${formatNumber(passed)} passed`,
    `${formatNumber(failed)} failed`,
    ...(unknown > 0 ? [`${formatNumber(unknown)} unknown`] : []),
  ].join(", ")
}

export function testsText({ tests_passed, tests_failed }: TestRun) {
  if (tests_passed === null && tests_failed === null) return "Not recorded"
  return [
    ...(tests_passed === null ? [] : [`${formatNumber(tests_passed)} passed`]),
    ...(tests_failed === null ? [] : [`${formatNumber(tests_failed)} failed`]),
  ].join(", ")
}
