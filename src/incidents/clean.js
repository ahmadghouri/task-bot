// Makes the text of an error safe to store, and derives what may be shown in public and what groups it.
import { createHash } from "node:crypto";
import { cut, hidePersonal } from "../memory/sanitize.js";
import { redact } from "../redact.js";
import { clean as withoutHidden } from "../runner/prompt.js";

const HOME = /([\\/](?:Users|home)[\\/])[^\\/\n:"'<>|]+/gi; // the folder name is often a person's name

// Before anything is stored: no secrets, no obvious personal data, no invisible characters.
export const safeText = (text, max) => cut(hidePersonal(redact(withoutHidden(text))).replace(HOME, "$1user"), max);

export const safeType = (type) => (/^[A-Za-z_$][\w$.]{0,59}$/.test(type) ? type : "Error"); // anything else could be a sentence

// A quoted value can be a customer's name. After these words it is part of the code.
const CODE_WORD = "reading|setting|module|package|property|path|model|column|table|relation|function|method|export named";
const QUOTED = new RegExp(`(\\b(?:${CODE_WORD})\\s+)?(?:"([^"]{0,500})"|(?<![\\w])'([^']{0,500})'(?!\\w)|\`([^\`]{0,500})\`)`, "gi");
const IDENTIFIER = /^[\w$@.][\w$./@[\]-]{0,59}$/;

// The same error gives the same text, whatever id, amount or name it was about. One line without markdown fences, comments or mentions.
export function publicMessage(message) {
  const text = message
    .slice(0, 1000)
    .replace(/\s+/g, " ")
    .replace(/\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s"'`<>)]+/gi, "{url}")
    .replace(/[^\s@"'`<>()]{1,64}@[^\s@"'`<>()]{1,100}/g, "{email}")
    .replace(/=\s*\([^)]{0,300}\)/g, "={value}") // Postgres: Key (name)=(...)
    .replace(QUOTED, (_, word, ...values) => {
      const value = values.slice(0, 3).find((v) => v !== undefined);
      return word && IDENTIFIER.test(value) ? `${word}'${value}'` : `${word ?? ""}{value}`;
    })
    .replace(/(?:\b[A-Za-z]:[\\/]|\\\\|(?<![\w.}'])\/)[^\s"'`,;)]+/g, "{path}")
    .replace(/=[^\s,;{}]+/g, "={value}")
    .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, "{id}")
    .replace(/\b(?=[a-f]*\d)(?=\d*[a-f])[0-9a-f]{8,}\b/gi, "{id}")
    .replace(/\b(?=[A-Za-z_]*\d)[\w-]{16,}\b/g, "{id}")
    .replace(/\p{Nd}+(?:[.,:-]\p{Nd}+)*/gu, "{n}")
    .replace(/[@`]/g, "").replace(/<!-+|-+>/g, "-")
    .trim();
  return cut(text, 200);
}

const NOT_OWN = /(?:^|\/)node_modules\/|^node:|^internal\/|^webpack\/|^native$|^<anonymous>$/;
const FILE = /^[\p{L}\p{N}_./@()[\]+$~ -]{1,200}$/u;

// -> a path inside the app, or null. The snippet cuts off the app's folder. Of any other full path only the file name
// is kept: the rest can hold a user name.
function ownFile(place) {
  let file = place.replace(/\\/g, "/").replace(/[?#].*$/, "").trim();
  if (NOT_OWN.test(file)) return null;
  file = file.replace(/^webpack(?:-internal)?:\/\/.*?\/\.\//, "").replace(/^https?:\/\/[^/]*\//i, "").replace(/^file:\/+(?=[A-Za-z]:)|^file:\/\//i, "").replace(/^(?:\.\/)+/, "");
  if (/^(?:\/|[A-Za-z]:)|(?:^|\/)\.\.(?:\/|$)/.test(file)) file = file.split("/").pop();
  return file && FILE.test(file) ? file : null;
}

// Own code only, top first: [{ file, line, fn }]. Understands V8 ("at fn (file:1:2)") and Firefox/Safari ("fn@file:1:2").
export function ownFrames(stack, max = 5) {
  const frames = [];
  for (const raw of stack.split("\n").slice(0, 60)) {
    const line = raw.trim().slice(0, 600);
    let fn = "", place;
    if (line.startsWith("at ")) {
      const open = line.endsWith(")") ? line.lastIndexOf(" (") : -1;
      fn = open > 0 ? line.slice(3, open) : "";
      place = open > 0 ? line.slice(open + 2, -1) : line.slice(3).replace(/^async /, "");
    } else if (line.includes("@")) {
      fn = line.slice(0, line.indexOf("@"));
      place = line.slice(line.indexOf("@") + 1);
    } else continue;
    const at = place.match(/:(\d{1,9})(?::\d{1,9})?$/);
    const file = at && ownFile(place.slice(0, at.index));
    if (!file) continue;
    fn = fn.replace(/^(?:async |new )+/, "").replace(/ \[as .*$/, "").replace(/^(?:Object|Module)\./, "");
    frames.push({ file, line: Number(at[1]), fn: /^[\w$.#]{1,100}$/.test(fn) ? fn : "" });
    if (frames.length === max) break;
  }
  return frames;
}

// "index-Bx81kQ2z.js" gets another name with every build
const withoutHash = (file) => file.replace(/[-.](?=\w*[\dA-Z])\w{8,20}(?=\.[cm]?js$)/, "");

// Line numbers stay out: they move with every change to the file. The project keeps the value from being guessed from outside.
export const fingerprintOf = (project, { type, message, frames }) =>
  createHash("sha256").update(JSON.stringify([String(project), type, message, frames.slice(0, 3).map((f) => [withoutHash(f.file), f.fn])])).digest("hex");
