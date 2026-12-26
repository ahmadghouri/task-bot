// The "preview" part of .taskbot.json. Only the copy in the main folder counts: a branch could bring its own.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { BOT_DIR, fileSettings } from "../env.js";
import { BotError } from "../errors.js";
import { samePath } from "../git/worktrees.js";
import { CONFIG_FILE, projectConfig } from "../repo.js";

export const MAX_SERVICES = 4;
export const SETUP_MINUTES = 10;
const MAX_ENV_FILE = 64 * 1024;

const command = z.string().trim().min(1).max(1000);
const urlPath = z.string().regex(/^\/[^\s?#]*$/, "/ se shuru ho").max(200);
const envName = z.string().regex(/^[A-Za-z_]\w*$/).max(100);
const Service = z.strictObject({
  name: z.string().regex(/^[a-z][a-z0-9_]{0,19}$/, "chhote huroof, hindse aur _ (max 20)"),
  command,
  cwd: z.string().trim().min(1).max(200).default("."),
  path: urlPath.optional(), // requests under this path go to this service; the one without it gets all others
  ready: urlPath.optional(),
  env: z.record(envName, z.string().max(2000)).default({}),
});
const Schema = z.strictObject({
  services: z.array(Service).min(1).max(MAX_SERVICES),
  setup: command.optional(), // e.g. pnpm install, once before the services
  env_file: z.string().trim().min(1).max(500).optional(),
  ready_seconds: z.number().int().min(5).max(600).default(120),
  idle_minutes: z.number().int().min(5).max(240).default(30),
  max_minutes: z.number().int().min(10).max(720).default(240),
  allow_public: z.boolean().default(false),
});

const invalid = (why) => new BotError("PREVIEW_CONFIG_INVALID", `${CONFIG_FILE} mein "preview" theek nahi: ${why} User isay theek kare.`);

// null = the project has no preview.
export function previewConfig(raw) {
  if (raw === undefined || raw === null) return null;
  const parsed = Schema.safeParse(raw);
  if (!parsed.success) throw invalid(parsed.error.issues.map((i) => `${i.path.join(".") || "preview"}: ${i.message}`).join("; ") + ".");
  const config = parsed.data;
  const names = config.services.map((s) => s.name);
  if (new Set(names).size !== names.length) throw invalid("ek naam do services ka hai.");
  if (config.services.filter((s) => !s.path).length !== 1) throw invalid(`thek ek service baghair "path" ke ho (aam taur par frontend), baqi sab ka "path" likhein, e.g. "/api".`);
  const paths = config.services.flatMap((s) => (s.path ? [s.path.replace(/\/+$/, "")] : []));
  if (paths.includes("") || new Set(paths).size !== paths.length) throw invalid(`har "path" alag ho aur sirf "/" na ho.`);
  for (const s of config.services) {
    if (path.isAbsolute(s.cwd) || s.cwd.split(/[\\/]/).includes("..")) throw invalid(`${s.name}.cwd project ke andar ka folder ho.`);
  }
  return config;
}

export const loadPreviewConfig = (mainRoot) => previewConfig(projectConfig({ root: mainRoot, mainRoot }).preview);
export const hashOf = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function parseEnv(text) {
  const found = {};
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/);
    if (m) found[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return found;
}

// Test values of the project. The bot's own secrets are refused, by file and by value.
export function readEnvFile(file, mainRoot) {
  if (!file) return {};
  const full = path.resolve(mainRoot, file);
  let text;
  try {
    if (fs.statSync(full).size > MAX_ENV_FILE) throw invalid("env_file bohat bari hai.");
    text = fs.readFileSync(full, "utf8");
  } catch (e) {
    throw e instanceof BotError ? e : invalid(`env_file nahi parhi ja saki (${e.code}).`);
  }
  const own = [path.join(BOT_DIR, ".env"), process.env.TASKBOT_ENV_FILE].filter(Boolean);
  if (own.some((f) => samePath(f, full))) throw invalid("env_file task-bot ki apni .env nahi ho sakti.");
  const values = parseEnv(text);
  const secrets = new Set([...Object.entries(fileSettings()), ...Object.entries(process.env)]
    .filter(([k, v]) => v?.length >= 8 && /^MONGO_URI$|^DISCORD_|^GITHUB_WEBHOOK|^GH_TOKEN$|^GITHUB_TOKEN$/.test(k)).map(([, v]) => v));
  const shared = Object.keys(values).filter((k) => secrets.has(values[k]));
  if (shared.length) throw invalid(`env_file mein ${shared.join(", ")} task-bot ki apni secret value hai. Preview ko alag test database/values dein.`);
  return values;
}
