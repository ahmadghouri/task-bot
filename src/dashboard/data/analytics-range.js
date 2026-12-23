// Shared by analytics and agents: caller scope, params and date ranges in the report time zone.
import mongoose from "mongoose";
import { z } from "zod";
import { BotError } from "../../errors.js";
import { addDays, dateIn, periodFor, reportZone } from "../../reports/period.js";

export const MAX_DAYS = { daily: 92, weekly: 371 };
export const DEFAULT_DAYS = { daily: 30, weekly: 84 };
export const QUERY_MS = 15_000;

export const dateParam = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
// Numbers may arrive as text from a URL.
export const pageParams = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
};

// A missing list is a bug in the caller, never "all projects". Aggregations do not cast, so ids are cast here.
export function scopeOf(caller) {
  if (!Array.isArray(caller?.projects)) throw new BotError("SCOPE_MISSING", "Projects ki list lazmi hai.");
  if (!caller.projects.every((id) => mongoose.isObjectIdOrHexString(id))) throw new BotError("SCOPE_INVALID", "Projects ki list sahi nahi.");
  return { $in: caller.projects.map((id) => new mongoose.Types.ObjectId(String(id))) };
}

export function parseParams(schema, params) {
  const r = schema.safeParse(params ?? {});
  if (!r.success) throw new BotError("PARAMS_INVALID", r.error.issues.map((i) => `${i.path.join(".") || "params"}: ${i.message}`).join("; "));
  return r.data;
}

// Whole days or whole Monday-to-Sunday weeks: a weekly range grows to full weeks, so every bar is comparable.
export function rangeOf({ from, to, interval = "daily" }, now = new Date()) {
  const zone = reportZone();
  const last = periodFor(interval, { date: to, zone, now });
  // Checked before any loop, so a huge range costs nothing. periodFor also checks that the date exists.
  const first = periodFor(interval, { date: from ?? addDays(to ?? dateIn(zone, now), 1 - DEFAULT_DAYS[interval]), zone, now });
  if (first.from > last.from) throw new BotError("DATE_RANGE_INVALID", `'from' (${first.from}) 'to' (${last.to}) ke baad hai.`);
  const days = (Date.parse(last.to) - Date.parse(first.from)) / 86_400_000 + 1;
  if (days > MAX_DAYS[interval]) throw new BotError("DATE_RANGE_TOO_LONG", `Range ${days} din ki hai. ${interval} ke liye zyada se zyada ${MAX_DAYS[interval]} din.`);
  return { interval, zone, from: first.from, to: last.to, start: first.start, end: last.end, partial: now < last.end };
}

export function bucketsOf({ interval, zone, from, to }, now = new Date()) {
  const out = [];
  for (let date = from; date <= to; date = addDays(date, interval === "weekly" ? 7 : 1)) {
    const p = periodFor(interval, { date, zone, now });
    out.push({ from: p.from, to: p.to, start: p.start, end: p.end, partial: now < p.end });
  }
  return out;
}

export const publicRange = ({ interval, zone, from, to, start, end, partial }) =>
  ({ interval, zone, from, to, start: start.toISOString(), end: end.toISOString(), partial });
