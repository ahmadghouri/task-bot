// Text that people or agents typed, made safe for a report or a Discord reply.
import os from "node:os";
import { redact } from "../redact.js";

// Folder names often hold the name of the PC's user.
const END = "[^\\s\"'`<>|,;)]*";
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// This PC's own home folder, exactly: its name can contain spaces, which the general rules cannot follow.
const OWN_HOME = new RegExp(os.homedir().split(/[\\/]+/).filter(Boolean).map(escapeRegex).join("[\\\\/]+") + END, "gi");
const PATHS = [
  new RegExp(`\\bfile:\\/\\/${END}`, "gi"),
  OWN_HOME,
  /\b[A-Za-z]:[\\/](?:[^\\/:\r\n"'`<>|]*[\\/])*[^\s\\/:"'`<>|,;)]*/g,
  new RegExp(`\\\\\\\\[\\w.$-]+\\\\${END}`, "g"), // \\server\share
  new RegExp(`(?<![\\w/.:-])(?:/mnt)?/[a-z]/Users/${END}`, "gi"), // Git Bash and WSL
  new RegExp(`(?<![\\w/.:-])/(?:home|Users|root)/${END}`, "g"),
];

export function clean(text, max = 300) {
  const safe = PATHS.reduce((s, path) => s.replace(path, "[local path]"), redact(String(text ?? "")));
  const chars = [...safe.replace(/\s+/g, " ").trim()];
  return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : chars.join("");
}

export const escapeMd = (text) => text.replace(/[\\`*_[\]<>~|]/g, "\\$&");

export const link = (label, url) => (/^https?:\/\/[^\s()<>]+$/.test(url || "") ? `[${label}](${url})` : "");
export const prLink = (url) => link(`PR #${url?.match(/\/pull\/(\d+)/)?.[1] ?? "?"}`, url);
