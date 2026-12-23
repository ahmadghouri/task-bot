// Dates, durations and numbers. Every function accepts null and then gives an em dash.
export const EMPTY = "—"

const LOCALE = "en-GB"
const dateFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium" })
const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: "medium",
  timeStyle: "short",
})
const relativeFormat = new Intl.RelativeTimeFormat("en", { numeric: "auto" })
const numberFormat = new Intl.NumberFormat("en")
const percentFormat = new Intl.NumberFormat("en", {
  style: "percent",
  maximumFractionDigits: 1,
})

type Maybe<T> = T | null | undefined

function parse(iso: Maybe<string>) {
  const date = iso ? new Date(iso) : null
  return date && !Number.isNaN(date.getTime()) ? date : null
}
const isNumber = (n: Maybe<number>): n is number =>
  typeof n === "number" && Number.isFinite(n)

export function formatDate(iso: Maybe<string>) {
  const date = parse(iso)
  return date ? dateFormat.format(date) : EMPTY
}

export function formatDateTime(iso: Maybe<string>) {
  const date = parse(iso)
  return date ? dateTimeFormat.format(date) : EMPTY
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000_000],
  ["month", 2_592_000_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
]

export function formatRelative(iso: Maybe<string>, now = Date.now()) {
  const date = parse(iso)
  if (!date) return EMPTY
  const diff = date.getTime() - now
  const unit = UNITS.find(([, ms]) => Math.abs(diff) >= ms)
  return unit
    ? relativeFormat.format(Math.trunc(diff / unit[1]), unit[0])
    : "just now"
}

// The two largest units are enough: "2d 4h", "3m 12s", "850 ms".
export function formatDuration(ms: Maybe<number>) {
  if (!isNumber(ms) || ms < 0) return EMPTY
  if (ms < 1000) return `${Math.round(ms)} ms`
  const seconds = Math.round(ms / 1000)
  const parts: [number, string][] = [
    [Math.floor(seconds / 86_400), "d"],
    [Math.floor(seconds / 3600) % 24, "h"],
    [Math.floor(seconds / 60) % 60, "m"],
    [seconds % 60, "s"],
  ]
  const first = parts.findIndex(([n]) => n > 0)
  return parts
    .slice(first, first + 2)
    .filter(([n]) => n > 0)
    .map(([n, unit]) => `${n}${unit}`)
    .join(" ")
}

export const formatNumber = (n: Maybe<number>) =>
  isNumber(n) ? numberFormat.format(n) : EMPTY

// 0..1
export const formatPercent = (n: Maybe<number>) =>
  isNumber(n) ? percentFormat.format(n) : EMPTY

// A total that stopped at a limit is a lower bound: "10,000+".
export const formatTotal = (n: Maybe<number>, truncated = false) =>
  formatNumber(n) + (truncated && isNumber(n) ? "+" : "")
