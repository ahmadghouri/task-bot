import { fileSettings } from "./env.js";

// Removes likely secrets before text leaves this PC (GitHub, Discord) or reaches the agent.
// The lengths are bounded: with "*" a long hyphenated line takes seconds.
const NAME = "[\\w-]{0,60}(?:password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credentials?)[\\w-]{0,60}";
const HIDDEN = "[REDACTED]";
const RULES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, HIDDEN],
  [/https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\S+/gi, HIDDEN],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|sk-[\w-]{20,}|sk_(?:live|test)_\w{10,}|xox[abprs]-[\w-]{10,}|AKIA[A-Z0-9]{16}|AIza[\w-]{30,})/g, HIDDEN],
  [/\b[MNO][\w-]{22,}\.[\w-]{6}\.[\w-]{27,}/g, HIDDEN], // Discord bot token
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, HIDDEN],
  [/\b(Bearer|Basic)\s+[\w.~+/=-]{12,}/gi, `$1 ${HIDDEN}`],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]*:)[^\s@/]+@/gi, `$1${HIDDEN}@`],
  [new RegExp(`(\\b${NAME}\\s*=\\s*)("[^"]*"|'[^']*'|[^\\s"'&;,]{4,})`, "gi"), `$1${HIDDEN}`],
  [new RegExp(`("${NAME}"\\s*:\\s*)"[^"]*"`, "gi"), `$1"${HIDDEN}"`],
  // "password: hunter22" is a secret, "fix token: refresh flow" is prose
  [new RegExp(`(\\b${NAME}\\s*:\\s*)(?=\\S*\\d)[^\\s"',]{8,}`, "gi"), `$1${HIDDEN}`],
];

function envSecrets() {
  const name = new RegExp(`^${NAME}$|WEBHOOK`, "i");
  return [...Object.entries(process.env), ...Object.entries(fileSettings())]
    .filter(([k, v]) => v && v.length >= 8 && name.test(k))
    .map(([, v]) => v)
    .sort((a, b) => b.length - a.length); // a secret that contains another one goes first
}

export function redact(value) {
  return hide(value, envSecrets());
}

function hide(value, secrets) {
  if (typeof value === "string") {
    let s = value;
    for (const secret of secrets) s = s.split(secret).join(HIDDEN);
    for (const [re, to] of RULES) s = s.replace(re, to);
    return s;
  }
  if (Array.isArray(value)) return value.map((v) => hide(v, secrets));
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hide(v, secrets)]));
  return value;
}
