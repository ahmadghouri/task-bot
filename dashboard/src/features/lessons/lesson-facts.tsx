import type { ReactNode } from "react"

import { TaskLink } from "@/components/links"
import { Badge } from "@/components/ui/badge"
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
} from "@/components/ui/item"
import { formatDateTime, formatNumber } from "@/lib/format"
import { humanize } from "@/lib/status"

import type { LessonChange, LessonDetail, LessonEvidence } from "./types"
import { kindLabel } from "./use-lessons"

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </section>
  )
}

function Evidence({ evidence }: { evidence: LessonEvidence }) {
  const facts = [
    kindLabel(evidence.source),
    evidence.agent,
    evidence.commit && `commit ${evidence.commit.slice(0, 7)}`,
    formatDateTime(evidence.at),
  ]
  return (
    <Item variant="outline" size="sm" role="listitem">
      <ItemContent className="min-w-0">
        {evidence.task ? <TaskLink task={evidence.task} /> : "Unknown task"}
        {evidence.note && <p className="wrap-anywhere">{evidence.note}</p>}
        <ItemDescription className="line-clamp-none">
          {facts.filter(Boolean).join(" · ")}
        </ItemDescription>
        {evidence.withdrawn && (
          <Badge variant="outline">Corrected later, does not count</Badge>
        )}
      </ItemContent>
    </Item>
  )
}

function Change({ change }: { change: LessonChange }) {
  return (
    <Item variant="outline" size="sm" role="listitem">
      <ItemContent className="min-w-0">
        <p>
          {humanize(change.action)} by {change.by}
          {change.reason && ` (${change.reason})`}
        </p>
        {change.textBefore && (
          <p className="wrap-anywhere">Before: {change.textBefore}</p>
        )}
        <ItemDescription>{formatDateTime(change.at)}</ItemDescription>
      </ItemContent>
    </Item>
  )
}

export function LessonFacts({ lesson }: { lesson: LessonDetail }) {
  const { evidence, evidenceTotal, files, history } = lesson
  return (
    <>
      <Section
        title={`Where it comes from: ${formatNumber(lesson.repeats)} ${lesson.repeats === 1 ? "task" : "tasks"}`}
      >
        <ItemGroup>
          {evidence.map((e) => (
            <Evidence key={e.id} evidence={e} />
          ))}
        </ItemGroup>
        {evidenceTotal > evidence.length && (
          <p className="text-sm text-muted-foreground">
            The newest {formatNumber(evidence.length)} of{" "}
            {formatNumber(evidenceTotal)}.
          </p>
        )}
      </Section>
      {files.length > 0 && (
        <Section title="Files">
          <ul className="flex flex-col gap-1 text-sm">
            {files.map((file) => (
              <li key={file}>
                <code className="break-all">{file}</code>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {history.length > 0 && (
        <Section title="Changes">
          <ItemGroup>
            {history.map((change, i) => (
              <Change key={i} change={change} />
            ))}
          </ItemGroup>
        </Section>
      )}
    </>
  )
}
