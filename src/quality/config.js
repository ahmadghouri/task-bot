// Reads the quality-gate part of .taskbot.json. A mistake here is an error, never a skipped check.
import { BotError } from "../errors.js";
import { CONFIG_FILE } from "../repo.js";

export const CHECKS = ["lint", "typecheck", "test", "build"]; // run order: cheap ones first

const invalid = (why) => new BotError("CONFIG_INVALID", `${CONFIG_FILE}: ${why} User isay theek kare.`);
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isText = (v) => typeof v === "string" && v.trim() !== "";

function isDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().startsWith(s); // rejects 2026-02-30
}

function localDate(d = new Date()) {
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function qualityConfig(cfg) {
  const { checks = {}, test_command: oldTest, setup_command, allow_failures = [] } = cfg;
  if (!isObject(checks)) throw invalid(`"checks" object hona chahiye, e.g. { "test": "npm test" }.`);
  for (const [name, command] of Object.entries(checks)) {
    if (!CHECKS.includes(name)) throw invalid(`checks mein "${name}" maloom nahi. Sirf ye: ${CHECKS.join(", ")}.`);
    if (!isText(command)) throw invalid(`checks.${name} ek command (text) honi chahiye. Check nahi chahiye to line hata dein.`);
  }
  if (oldTest && !isText(oldTest)) throw invalid("test_command text honi chahiye.");
  if (oldTest && checks.test && oldTest !== checks.test) throw invalid("test_command aur checks.test alag alag hain. Sirf checks.test rakhein.");
  if (setup_command !== undefined && !isText(setup_command)) throw invalid("setup_command text honi chahiye.");

  if (!Array.isArray(allow_failures)) throw invalid(`"allow_failures" list honi chahiye.`);
  allow_failures.forEach((a, i) => {
    const at = `allow_failures[${i}]`;
    if (!isObject(a) || !CHECKS.includes(a.check)) throw invalid(`${at}.check in mein se ho: ${CHECKS.join(", ")}.`);
    if (!isText(a.reason)) throw invalid(`${at}.reason lazmi hai.`);
    if (!isText(a.until) || !isDate(a.until)) throw invalid(`${at}.until sahi tareekh ho (YYYY-MM-DD).`);
  });

  const all = { ...(oldTest && { test: oldTest }), ...checks };
  return {
    checks: Object.fromEntries(CHECKS.filter((c) => all[c]).map((c) => [c, all[c]])),
    setup_command,
    allow_failures,
  };
}

// `until` is the last day the exception counts.
export function findException(allow_failures, check, today = localDate()) {
  const mine = allow_failures.filter((a) => a.check === check);
  const exception = mine.find((a) => a.until >= today);
  return { exception, expired: exception ? undefined : mine.map((a) => a.until).sort().pop() };
}
