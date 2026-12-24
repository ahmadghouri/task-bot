// Talks to the Discord webhook. Queueing and retries live in services/notifications.js.
import fs from "node:fs";
import { setting, settingNames } from "./env.js";
import { BotError } from "./errors.js";
import { sleep } from "./util.js";

const FORUM_NEEDS_THREAD = 220001;
const NOT_A_FORUM = 220003;
const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MESSAGE = 10008;

// A project can have its own channel: DISCORD_WEBHOOK_URL_MY_SHOP for the repo "my-shop". Others use DISCORD_WEBHOOK_URL.
export const webhookName = (project) => `DISCORD_WEBHOOK_URL_${project.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "")}`;
export const ownWebhook = (project) => setting(webhookName(project)).trim();
export const webhookOf = (project) => ownWebhook(project) || setting("DISCORD_WEBHOOK_URL").trim();
export const allWebhooks = () => settingNames().filter((n) => /^DISCORD_WEBHOOK_URL(_\w+)?$/.test(n)).map((n) => setting(n).trim()).filter(Boolean);

// The person to call when a task needs them. Everything else then arrives without a sound.
export const MENTION_SETTING = "DISCORD_MENTION_USER";
export const USER_ID = /^\d{17,20}$/;
export const mentionUser = () => { const id = setting(MENTION_SETTING).trim(); return USER_ID.test(id) ? id : ""; };
const SILENT = 1 << 12; // SUPPRESS_NOTIFICATIONS

export const WEBHOOK_FORMAT = /^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+\/?(?:\?\S*)?$/i;

// Asks Discord about a webhook without posting anything. -> its name
export async function checkWebhook(url) {
  let res;
  try {
    res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10_000) });
  } catch {
    // reported below
  }
  if ([401, 403, 404].includes(res?.status)) throw new BotError("WEBHOOK_REJECTED", "Discord is webhook ko nahi pehchanta. URL dobara copy karein.");
  if (!res?.ok) throw new BotError("DISCORD_UNREACHABLE", "Discord se jawab nahi mila. Thori dair baad dobara try karein.");
  return String((await res.json().catch(() => ({}))).name ?? "webhook");
}

const webhook = (hook, path, query) => {
  const url = new URL(hook);
  url.pathname = url.pathname.replace(/\/+$/, "") + path;
  for (const [k, v] of Object.entries(query)) if (v) url.searchParams.set(k, v);
  return url;
};

// Pictures that are gone by now are left out: the message matters more.
function withFiles(json, files) {
  const form = new FormData();
  form.set("payload_json", json);
  for (const [i, { path, name }] of files.entries()) {
    try {
      form.set(`files[${i}]`, new Blob([fs.readFileSync(path)]), name);
    } catch {}
  }
  return form;
}

// -> { ok, status, json } or null when Discord cannot be reached
async function request(method, url, body, files) {
  const json = JSON.stringify({ allowed_mentions: { parse: [] }, ...body });
  for (let attempt = 0; attempt < 3; attempt++) {
    let res, answer;
    try {
      res = await fetch(url, {
        method,
        ...(files?.length ? { body: withFiles(json, files) } : { headers: { "Content-Type": "application/json" }, body: json }),
        signal: AbortSignal.timeout(files?.length ? 60_000 : 10_000),
      });
      answer = await res.json().catch(() => ({}));
    } catch {
      await sleep(400 * (attempt + 1));
      continue;
    }
    if (res.status === 429) await sleep(Math.min((answer.retry_after || 1) * 1000, 10_000));
    else if (res.status >= 500) await sleep(400 * (attempt + 1));
    else return { ok: res.ok, status: res.status, json: answer };
  }
  return null;
}

const unreachable = { retryLater: true, note: "Discord tak pohanch nahi hui" };

// -> { discord } sent | { note } rejected for good | { retryLater, note }
export async function send(hook, task, { content, embed, threadName, mention, files }) {
  const user = mentionUser();
  const text = [mention && user && `<@${user}>`, content].filter(Boolean).join(" ");
  const threadId = task.discord?.thread_id;
  let plain = task.discord?.mode === "plain";
  const post = () => request("POST", webhook(hook, "", { wait: "true", thread_id: threadId }), {
    username: "DevFlow Bot",
    ...(text && { content: text.slice(0, 1900) }),
    ...(user && (mention ? { allowed_mentions: { parse: [], users: [user] } } : { flags: SILENT })),
    ...(embed && { embeds: [embed] }),
    ...(!threadId && !plain && { thread_name: (threadName || `#${task.issue} ${task.title}`).slice(0, 95) }),
  }, files);

  let r = await post();
  // Text channel or forum? Discord tells us; switch once and send again.
  if (r && !r.ok && !threadId && r.json.code === (plain ? FORUM_NEEDS_THREAD : NOT_A_FORUM)) {
    plain = !plain;
    r = await post();
  }
  if (files?.length && [400, 413].includes(r?.status)) { // perhaps only the pictures were refused
    files = undefined;
    r = await post();
  }
  if (!r) return unreachable;
  if (r.ok) return { discord: { ...(plain ? { mode: "plain" } : { mode: "thread", thread_id: threadId || r.json.channel_id }), message_id: r.json.id } };
  const note = `Discord error ${r.status}`;
  // 400 = this message is bad, deleted ticket = nowhere to post it. Anything else is a webhook problem: keep it.
  if (r.status === 400 || (threadId && r.json.code === UNKNOWN_CHANNEL)) return { note: note + " (message nahi gaya)" };
  return { retryLater: true, note: note + " (webhook check karein)" };
}

// Changes the task's first message. -> {} done | { gone } deleted by someone | { note } | { retryLater, note }
export async function editCard(hook, { discord }, embed) {
  const r = await request("PATCH", webhook(hook, `/messages/${discord.message_id}`, { thread_id: discord.thread_id }), { embeds: [embed] });
  if (!r) return unreachable;
  if (r.ok) return {};
  if ([UNKNOWN_MESSAGE, UNKNOWN_CHANNEL].includes(r.json.code)) return { gone: true };
  const note = `Discord error ${r.status}`;
  if (r.status === 400) return { note: note + " (card update nahi hua)" };
  return { retryLater: true, note: note + " (webhook check karein)" };
}
