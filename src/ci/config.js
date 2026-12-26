// Reads require_ci of .taskbot.json. Off unless the user sets it.
import { BotError } from "../errors.js";
import { CONFIG_FILE } from "../repo.js";

const MAX = 20;
const isName = (v) => typeof v === "string" && v.trim() !== "" && v.length <= 200;

// -> undefined: off. []: whatever CI the project has must pass. [names]: these checks must also have succeeded.
export function ciRequired({ require_ci: v }) {
  if (v === undefined || v === false) return undefined;
  if (v === true) return [];
  if (Array.isArray(v) && v.length && v.length <= MAX && v.every(isName)) return [...new Set(v.map((n) => n.trim()))];
  throw new BotError("CONFIG_INVALID", `${CONFIG_FILE}: "require_ci" true, false ya checks ke naam ki list ho, e.g. ["checks"]. User isay theek kare.`);
}
