// Talks to the Discord webhook. Queueing and retries live in services/notifications.js.
import { setting } from "./env.js";
import { sleep } from "./util.js";

const FORUM_NEEDS_THREAD = 220001;
const NOT_A_FORUM = 220003;
const UNKNOWN_CHANNEL = 10003;
const UNKNOWN_MESSAGE = 10008;

const webhook = (path, query) => {
  const url = new URL(setting("DISCORD_WEBHOOK_URL"));
  url.pathname = url.pathname.replace(/\/+$/, "") + path;
  for (const [k, v] of Object.entries(query)) if (v) url.searchParams.set(k, v);
  return url;
};

// -> { ok, status, json } or null when Discord cannot be reached
async function request(method, url, body) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let res, json;
    try {
      res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(10_000),
      });
      json = await res.json().catch(() => ({}));
    } catch {
      await sleep(400 * (attempt + 1));
      continue;
    }
    if (res.status === 429) await sleep(Math.min((json.retry_after || 1) * 1000, 10_000));
    else if (res.status >= 500) await sleep(400 * (attempt + 1));
    else return { ok: res.ok, status: res.status, json };
  }
  return null;
}

const unreachable = { retryLater: true, note: "Discord tak pohanch nahi hui" };

// -> { discord } sent | { note } rejected for good | { retryLater, note }
export async function send(task, { content, embed, threadName }) {
  const threadId = task.discord?.thread_id;
  let plain = task.discord?.mode === "plain";
  const post = () => request("POST", webhook("", { wait: "true", thread_id: threadId }), {
    username: "DevFlow Bot",
    ...(content && { content: content.slice(0, 1900) }),
    ...(embed && { embeds: [embed] }),
    ...(!threadId && !plain && { thread_name: (threadName || `#${task.issue} ${task.title}`).slice(0, 95) }),
  });

  let r = await post();
  // Text channel or forum? Discord tells us; switch once and send again.
  if (r && !r.ok && !threadId && r.json.code === (plain ? FORUM_NEEDS_THREAD : NOT_A_FORUM)) {
    plain = !plain;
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
export async function editCard({ discord }, embed) {
  const r = await request("PATCH", webhook(`/messages/${discord.message_id}`, { thread_id: discord.thread_id }), { embeds: [embed] });
  if (!r) return unreachable;
  if (r.ok) return {};
  if ([UNKNOWN_MESSAGE, UNKNOWN_CHANNEL].includes(r.json.code)) return { gone: true };
  const note = `Discord error ${r.status}`;
  if (r.status === 400) return { note: note + " (card update nahi hua)" };
  return { retryLater: true, note: note + " (webhook check karein)" };
}
