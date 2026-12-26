import { TaskLink } from "@/components/links"
import { ReviewBadge, StatusBadge, UnverifiedBadge } from "@/components/status"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { formatDateTime, formatNumber } from "@/lib/format"

import { Fact, Facts } from "./facts"
import { humanize } from "./model"
import type { AgentReview, ReviewFinding, TeamDetail } from "./types"

const ROLES = ["coder", "tester", "reviewer"]

export function TeamCard({ team }: { team: TeamDetail }) {
  const { reviews, reviews_total, tester_task } = team
  return (
    <Card>
      <CardHeader>
        <CardTitle>Agent team</CardTitle>
        <CardDescription>
          Agents choose their own names, so Task Bot cannot prove that a
          reviewer is independent. The merge stays your decision.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <Facts>
          {ROLES.map((role) => (
            <Fact key={role} label={humanize(role)}>
              <Members team={team} role={role} />
            </Fact>
          ))}
          <Fact label="Changes requested">
            {formatNumber(team.rounds_used)} of{" "}
            {formatNumber(team.rounds_allowed)} rounds
          </Fact>
        </Facts>
        {tester_task && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <TaskLink task={tester_task} />
            <StatusBadge status={tester_task.status} />
          </div>
        )}
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Reviews</h3>
          {reviews.length ? (
            <Accordion
              type="single"
              collapsible
              defaultValue={reviews[0].id}
              className="w-full"
            >
              {reviews.map((review) => (
                <ReviewItem key={review.id} review={review} />
              ))}
            </Accordion>
          ) : (
            <p className="text-sm text-muted-foreground">
              No review has been recorded yet.
            </p>
          )}
          {reviews_total > reviews.length && (
            <p className="text-sm text-muted-foreground">
              The newest {formatNumber(reviews.length)} of{" "}
              {formatNumber(reviews_total)} reviews are shown.
            </p>
          )}
        </section>
      </CardContent>
    </Card>
  )
}

function Members({ team, role }: { team: TeamDetail; role: string }) {
  const members = team.members.filter((member) => member.role === role)
  if (!members.length)
    return <span className="text-muted-foreground">Nobody yet</span>
  return members.map((member) => (
    <span key={member.name}>
      {member.name}
      {member.client && (
        <span className="text-muted-foreground"> ({member.client})</span>
      )}
    </span>
  ))
}

function ReviewItem({ review }: { review: AgentReview }) {
  const verdict = review.verdict === "approve" ? "approved" : review.verdict
  return (
    <AccordionItem value={review.id}>
      <AccordionTrigger>
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <ReviewBadge review={verdict} />
          {review.commit && <code>{review.commit.slice(0, 7)}</code>}
          <span>
            Round {formatNumber(review.round)}, {review.reviewer ?? "unknown"}
          </span>
          {!review.current && <Badge variant="outline">Outdated</Badge>}
        </span>
      </AccordionTrigger>
      <AccordionContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
          {formatDateTime(review.at)}
          {review.same_session && (
            <UnverifiedBadge reason="The coder or tester used the same agent session, so this may not be an independent review." />
          )}
        </div>
        <p className="break-words whitespace-pre-wrap">{review.summary}</p>
        {review.findings.length ? (
          <ul className="flex flex-col gap-3">
            {review.findings.map((finding, i) => (
              <Finding key={i} finding={finding} />
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">No findings.</p>
        )}
      </AccordionContent>
    </AccordionItem>
  )
}

function Finding({ finding }: { finding: ReviewFinding }) {
  const serious = finding.severity !== "minor"
  return (
    <li className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-2">
        <Badge variant={serious ? "destructive" : "outline"}>
          {humanize(finding.severity)}
        </Badge>
        {finding.file && (
          <code className="break-all">
            {finding.file}
            {finding.line && `:${finding.line}`}
          </code>
        )}
      </span>
      <p className="break-words whitespace-pre-wrap">{finding.text}</p>
    </li>
  )
}
