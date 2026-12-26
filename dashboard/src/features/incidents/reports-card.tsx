import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { formatDateTime, formatNumber } from "@/lib/format"

import type { IncidentDetail, Report } from "./types"

const summary = (report: Report) =>
  [
    formatDateTime(report.at),
    report.route,
    report.environment,
    report.release,
    report.count > 1 && `${formatNumber(report.count)} times`,
  ]
    .filter(Boolean)
    .join(" · ")

function Text({ label, value }: { label: string; value: string | null }) {
  if (!value) return null
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <h3 className="text-sm text-muted-foreground">{label}</h3>
      <pre
        className="max-h-96 overflow-auto rounded-md border bg-muted p-3 text-xs wrap-anywhere whitespace-pre-wrap"
        tabIndex={0}
        role="region"
        aria-label={label}
      >
        {value}
      </pre>
    </section>
  )
}

export function ReportsCard({ incident }: { incident: IncidentDetail }) {
  const { reports } = incident
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Newest reports</h2>
        </CardTitle>
        <CardDescription>
          The last 10, for up to 30 days. Secrets, email addresses and phone
          numbers that Task Bot recognised are removed. Do not copy this into a
          public issue.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {reports.length ? (
          <Accordion
            type="single"
            collapsible
            defaultValue={reports[0].id}
            className="w-full"
          >
            {reports.map((report) => (
              <AccordionItem key={report.id} value={report.id}>
                <AccordionTrigger className="wrap-anywhere">
                  {summary(report)}
                </AccordionTrigger>
                <AccordionContent className="flex flex-col gap-4">
                  <Text label="Message" value={report.message} />
                  <Text label="Stack" value={report.stack} />
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        ) : (
          <p className="text-sm text-muted-foreground">
            The reports of this error are older than 30 days and were deleted.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
