// Cleans text before it is stored as memory: no secrets, no code blocks, no obvious personal data.
// It only knows patterns. Names, addresses or a password written as plain prose pass through.
import { redact } from "../redact.js";

const MAX_CODE_LINES = 5;
const MAX_CODE_CHARS = 400;
const removed = (n) => `[code hata diya: ${n} lines]`;

const LIST = /^\s*(?:[-*•]|\d+[.)])\s/;
const CODE = [
  /[;{}]\s*$/, /=>/, /^\s*[\])}]+[,;]?\s*$/,
  /^\s*(?:import|export|const|let|var|function|async|class|def|return|if|for|while|switch|case|try|catch|public|private|protected|static|#include|package|using|func|fn)\b.*[({:;=]/,
  /^\s*(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|FROM|WHERE)\s/,
  /^(?:diff --git|@@ |\+\+\+ |--- |[+-]\s*\S.*[;{}()]\s*$)/,
  /^\s*<\/?[a-zA-Z][^>]*>/, /^\s*[\w.[\]"']+\s*=\s*\S/, /^\s*[\w.]+\(.*\)\s*$/, /^\s*"[^"]*"\s*:\s*\S/,
];

function stripFenced(text) {
  return text.replace(/^[ \t]*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)(?:\n[ \t]*\1[^\n]*$|$(?![\s\S]))/gm, (block, _fence, body) => {
    const lines = body.split("\n").length;
    return lines > MAX_CODE_LINES || body.length > MAX_CODE_CHARS ? removed(lines) : block;
  });
}

// Code pasted without a fence: many lines in a row that look like code.
function stripLoose(text) {
  const out = [];
  let run = [];
  let hits = 0;
  const flush = () => {
    if (hits > MAX_CODE_LINES) out.push(removed(run.length));
    else out.push(...run);
    run = [];
    hits = 0;
  };
  for (const line of text.split("\n")) {
    const isCode = !LIST.test(line) && CODE.some((re) => re.test(line));
    const inside = run.length > 0 && !LIST.test(line) && (line.trim() === "" || /^\s{2,}/.test(line));
    if (!isCode && !inside) flush();
    if (isCode) hits++;
    if (isCode || inside) run.push(line);
    else out.push(line);
  }
  flush();
  return out.join("\n");
}

function isCard(digits) {
  const sum = [...digits].reverse().reduce((s, d, i) => s + (i % 2 ? [0, 2, 4, 6, 8, 1, 3, 5, 7, 9][d] : Number(d)), 0);
  return sum % 10 === 0;
}

export const hidePersonal = (text) => text
  .replace(/\b[\w.%+-]+@(?:[\w-]+\.)+[A-Za-z]{2,}\b(?!:)/g, "[EMAIL]") // "git@host.com:repo" is not one
  .replace(/(?<![\w-])\d(?:[ -]?\d){12,18}(?![\w-])/g, (m) => (isCard(m.replace(/\D/g, "")) ? "[CARD]" : m))
  .replace(/(?<![\w-])\d{5}-\d{7}-\d(?![\w-])/g, "[ID]") // Pakistani CNIC
  .replace(/(?<![\w+.-])(?:\+\d(?:[ -]?\d){8,13}|03\d{2}[ -]?\d{7})(?![\w-])/g, "[PHONE]");

export function cut(text, max) {
  const chars = text.slice(0, max);
  return text.length > max ? chars.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "") + "…" : text;
}

// -> { text, notes }: notes tell the agent what was taken out.
export function sanitize(input, max) {
  const notes = [];
  const step = (text, fn, note) => {
    const next = fn(text);
    if (next !== text) notes.push(note);
    return next;
  };
  let text = input.replace(/\r\n?/g, "\n").trim();
  text = step(text, redact, "secrets chhupa diye");
  text = step(text, (t) => stripLoose(stripFenced(t)), "code block hata diya (code git mein rehta hai, yahan sirf baat likho)");
  text = step(text, (t) => t.replace(/(?<!\S)(?!https?:\/\/)\S{200,}/g, "[lamba data hata diya]"), "lamba data hata diya");
  text = step(text, hidePersonal, "email/phone/card number chhupa diye");
  text = step(text, (t) => cut(t, max), `text ${max} characters par kaat diya`);
  return { text: text.trim(), notes };
}
