import * as React from "react"
import { CircleAlertIcon, InboxIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import type { ApiState } from "@/hooks/use-api"
import type { ApiError } from "@/lib/api"

export function Page({
  title,
  description,
  actions,
  children,
}: {
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <title>{`${title} · Task Bot`}</title>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-xl font-semibold tracking-tight wrap-break-word">
            {title}
          </h1>
          {description && (
            <p className="text-sm text-muted-foreground">{description}</p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
      {children}
    </div>
  )
}

export function EmptyState({
  title = "Nothing here yet",
  text,
}: {
  title?: string
  text?: React.ReactNode
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <InboxIcon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {text && <EmptyDescription>{text}</EmptyDescription>}
      </EmptyHeader>
    </Empty>
  )
}

export function ErrorAlert({
  error,
  onRetry,
}: {
  error: ApiError
  onRetry?: () => void
}) {
  return (
    <Alert variant="destructive">
      <CircleAlertIcon />
      <AlertTitle>Could not load this</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <p>{error.message}</p>
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

export function LoadingState() {
  return (
    <div className="flex flex-col gap-3" role="status" aria-label="Loading">
      <Skeleton className="h-8 w-1/3" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  )
}

// One place for loading, error and empty. Old data stays visible while new data loads or a refresh fails.
export function AsyncView<T>({
  state,
  isEmpty,
  emptyTitle,
  emptyText,
  children,
}: {
  state: ApiState<T>
  isEmpty?: (data: NonNullable<T>) => boolean
  emptyTitle?: string
  emptyText?: React.ReactNode
  children: (data: NonNullable<T>) => React.ReactNode
}) {
  const { data, error, loading, reload } = state
  if (error && !loading) return <ErrorAlert error={error} onRetry={reload} />
  if (data === undefined) return <LoadingState />
  if (data === null || isEmpty?.(data))
    return <EmptyState title={emptyTitle} text={emptyText} />
  return children(data)
}
