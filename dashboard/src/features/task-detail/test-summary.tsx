import { CheckBadge, UnverifiedBadge } from "@/components/status"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@/components/ui/item"
import { formatDateTime, formatNumber, formatTotal } from "@/lib/format"

import { checkResult, humanize, ORIGINS } from "./model"
import type { TestRuns } from "./types"

type Summary = TestRuns["summary"]

// The newest result of each check. Verified, agent-chosen and reported runs are never added together.
export function TestSummary({ summary }: { summary: Summary }) {
  const count = (value: number) => formatTotal(value, summary.truncated)
  return (
    <section aria-label="Latest result of each check">
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {summary.checks.map((check) => (
          <li key={`${check.check}-${check.origin}`}>
            <Item variant="outline" size="sm">
              <ItemContent>
                <ItemTitle>{humanize(check.check)}</ItemTitle>
                <ItemDescription>
                  {ORIGINS[check.origin].label}: {count(check.passed)} of{" "}
                  {count(check.runs)} runs passed. Last run{" "}
                  {formatDateTime(check.last_run_at)}.
                </ItemDescription>
              </ItemContent>
              <ItemActions className="flex-wrap">
                <CheckBadge result={checkResult(check.last_passed)} />
                {!check.verified && (
                  <UnverifiedBadge reason={ORIGINS[check.origin].reason} />
                )}
              </ItemActions>
            </Item>
          </li>
        ))}
        {summary.reported > 0 && (
          <li>
            <Item variant="outline" size="sm">
              <ItemContent>
                <ItemTitle>Reported by agents</ItemTitle>
                <ItemDescription>
                  {formatNumber(summary.reported)} reported results. Not counted
                  as passed or failed.
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <UnverifiedBadge reason={ORIGINS.reported.reason} />
              </ItemActions>
            </Item>
          </li>
        )}
      </ul>
    </section>
  )
}
