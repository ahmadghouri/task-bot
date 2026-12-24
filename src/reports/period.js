// Report periods: a calendar day or a Monday-to-Sunday week in one time zone, as exact [start, end) instants.
import { setting } from "../env.js";
import { BotError } from "../errors.js";

const DAY = 86_400_000;
const formatters = new Map();

function formatter(zone) {
  if (!formatters.has(zone))
    formatters.set(zone, new Intl.DateTimeFormat("en-US", { timeZone: zone, calendar: "gregory", numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit" }));
  return formatters.get(zone);
}

export function reportZone() {
  const zone = setting("REPORT_TIMEZONE").trim() || Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    formatter(zone);
  } catch {
    throw new BotError("TIMEZONE_INVALID", `REPORT_TIMEZONE '${zone}' sahi nahi. IANA naam likhein, e.g. Asia/Karachi ya Europe/London.`);
  }
  return zone;
}

// The calendar date (YYYY-MM-DD) that a clock in the zone shows at this instant.
export function dateIn(zone, instant) {
  const p = Object.fromEntries(formatter(zone).formatToParts(instant).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// 0 to 23, as on a clock in the zone
export const hourIn = (zone, instant) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).format(instant));

export function addDays(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

// First instant of the date. Searched, not computed from an offset: with DST some days start at 01:00.
function startOf(date, zone) {
  const utc = Date.parse(`${date}T00:00:00Z`);
  let before = utc - 1.5 * DAY, from = utc + 1.5 * DAY;
  while (from - before > 1) {
    const mid = Math.floor((before + from) / 2);
    if (dateIn(zone, mid) >= date) from = mid;
    else before = mid;
  }
  return new Date(from);
}

function isDate(text) {
  if (!/^[12]\d{3}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().startsWith(text); // rejects 2026-02-30
}

// kind: "daily" | "weekly". date: any day of the period, today when it is missing.
export function periodFor(kind, { date, zone = reportZone(), now = new Date() } = {}) {
  const today = dateIn(zone, now);
  const day = date || today;
  if (!isDate(day)) throw new BotError("DATE_INVALID", `Tareekh '${day}' sahi nahi. YYYY-MM-DD likhein, e.g. ${today}.`);
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
  const first = kind === "weekly" ? addDays(day, -weekday) : day;
  const next = addDays(first, kind === "weekly" ? 7 : 1);
  if (first > today) throw new BotError("DATE_IN_FUTURE", `${day} abhi nahi aayi (aaj ${today}, ${zone}).`);
  return { kind, zone, from: first, to: addDays(next, -1), start: startOf(first, zone), end: startOf(next, zone) };
}
