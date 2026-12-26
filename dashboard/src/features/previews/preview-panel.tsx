import { CircleAlertIcon, InfoIcon } from "lucide-react"

import { ExternalLink } from "@/components/links"
import { AsyncView, EmptyState } from "@/components/page"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { formatDateTime, formatRelative } from "@/lib/format"

import { linkFor, reasonText } from "./model"
import { PreviewBadge } from "./preview-badge"
import { StartForm } from "./start-form"
import type { Preview, PreviewDetail } from "./types"
import { usePreview, type PreviewControl } from "./use-preview"

// Everything about the preview of one task. The task page and the pull request list both show it.
export function PreviewPanel({ taskId }: { taskId: string }) {
  const control = usePreview(taskId)
  return (
    <AsyncView state={control.state}>
      {(data) => (
        <div className="flex min-w-0 flex-col gap-4">
          <PanelContent data={data} control={control} />
          {control.error && (
            <Problem title="This did not work" text={control.error} />
          )}
        </div>
      )}
    </AsyncView>
  )
}

function PanelContent({
  data: { settings, problem, preview },
  control,
}: {
  data: PreviewDetail
  control: PreviewControl
}) {
  if (preview?.live) return <Running preview={preview} control={control} />
  if (!settings && problem?.code === "PREVIEW_NOT_CONFIGURED")
    return (
      <EmptyState
        title="No preview set up"
        text='Add a "preview" part to .taskbot.json in the project folder on the computer. docs/PREVIEW.md has examples.'
      />
    )
  return (
    <>
      {preview && <Ended preview={preview} />}
      {problem && (
        <Problem
          title="A preview cannot start now"
          text={reasonText(problem.code, problem.message)}
        />
      )}
      {settings && (
        <StartForm
          key={settings.hash}
          settings={settings}
          blocked={Boolean(problem)}
          busy={control.busy}
          onStart={control.start}
        />
      )}
    </>
  )
}

function Problem({ title, text }: { title: string; text: string }) {
  return (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="break-words">{text}</AlertDescription>
    </Alert>
  )
}

function Running({
  preview,
  control,
}: {
  preview: Preview
  control: PreviewControl
}) {
  const link = linkFor(preview)
  const { local, phone, public: open } = preview.urls
  return (
    <>
      <div
        className="flex flex-wrap items-center gap-2 text-sm"
        aria-live="polite"
      >
        <PreviewBadge preview={preview} />
        <span>
          Commit <code>{preview.commit?.slice(0, 7) ?? "—"}</code>
        </span>
        {preview.ends_at && (
          <span className="text-muted-foreground">
            Ends {formatRelative(preview.ends_at)} at the latest
          </span>
        )}
      </div>
      {preview.attention && (
        <Problem title="It could not be ended" text={preview.attention} />
      )}
      {preview.changed_since && (
        <Alert>
          <InfoIcon />
          <AlertTitle>The code has changed since the start</AlertTitle>
          <AlertDescription>
            Work went on in this folder, so you may see newer code than the
            commit above. Stop and start again to be sure.
          </AlertDescription>
        </Alert>
      )}
      {preview.note && (
        <Alert>
          <InfoIcon />
          <AlertTitle>Note</AlertTitle>
          <AlertDescription className="break-words">
            {preview.note}
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        {link && (
          <Button asChild>
            <a href={link} target="_blank" rel="noopener noreferrer">
              Open preview
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </Button>
        )}
        <Button
          variant="outline"
          disabled={control.busy || preview.stopping}
          onClick={() => void control.stop()}
        >
          {preview.stopping ? "Stopping…" : "Stop"}
        </Button>
      </div>
      {preview.state === "running" && !preview.stopping && (
        <ul className="flex flex-col gap-1 text-sm break-all">
          {local && (
            <li>
              On the computer: <ExternalLink href={local}>{local}</ExternalLink>
            </li>
          )}
          {phone && (
            <li>
              On your devices: <ExternalLink href={phone}>{phone}</ExternalLink>
            </li>
          )}
          {open && (
            <li>
              Public: <ExternalLink href={open}>{open}</ExternalLink>
            </li>
          )}
        </ul>
      )}
      <Logs preview={preview} />
    </>
  )
}

function Ended({ preview }: { preview: Preview }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <PreviewBadge preview={preview} />
        <span>{reasonText(preview.code, preview.message)}</span>
        <span className="text-muted-foreground">
          {formatDateTime(preview.finished_at)}
        </span>
      </div>
      {preview.state === "failed" && <Logs preview={preview} />}
    </>
  )
}

function Logs({ preview }: { preview: Preview }) {
  const logs = preview.services.filter((service) => service.output)
  if (!logs.length) return null
  return (
    <Accordion type="single" collapsible>
      {logs.map((service, i) => (
        <AccordionItem key={i} value={String(i)}>
          <AccordionTrigger>
            Log of {service.name ?? "the app"}
          </AccordionTrigger>
          <AccordionContent className="h-auto">
            <pre
              tabIndex={0}
              aria-label={`Log of ${service.name ?? "the app"}`}
              className="max-h-64 overflow-y-auto rounded-md bg-muted p-3 text-xs break-all whitespace-pre-wrap"
            >
              {service.output}
            </pre>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}
