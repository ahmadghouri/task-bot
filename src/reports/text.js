// Text that people or agents typed, made safe for a report or a Discord reply.
import { redact } from "../redact.js";

// Folder names often hold the name of the PC's user.
const WINDOWS_PATH = /\b[A-Za-z]:[\\/](?:[^\\/:\r\n"'`<>|]*[\\/])*[^\s\\/:"'`<>|,;)]*/g;
const HOME_PATH = /(?<![\w/.:-])\/(?:home|Users|root)\/[^\s"'`<>|,;)]*/g;

export function clean(text, max = 300) {
  const chars = [...redact(String(text ?? "")).replace(WINDOWS_PATH, "[local path]").replace(HOME_PATH, "[local path]").replace(/\s+/g, " ").trim()];
  return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : chars.join("");
}

export const escapeMd = (text) => text.replace(/[\\`*_[\]<>~|]/g, "\\$&");

export const link = (label, url) => (/^https?:\/\/[^\s()<>]+$/.test(url || "") ? `[${label}](${url})` : "");
export const prLink = (url) => link(`PR #${url?.match(/\/pull\/(\d+)/)?.[1] ?? "?"}`, url);
