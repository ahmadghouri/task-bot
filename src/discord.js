// Sends one message to the Discord webhook. Queueing and retries live in services/notifications.js.
import { setting } from "./env.js";
import { sleep } from "./util.js";

const FORUM_NEEDS_THREAD = 220001;
const NOT_A_FORUM = 220003;
const UNKNOWN_CHANNEL = 10003;

// -> { discord } sent | { note } rejected for good | { retryLater, note }
export async function send(task, payload) {
  const { content, embed, threadName } = payload;
  const threadId = task.discord?.thread_id;
  let plain = task.discord?.mode === "plain";
  let switched = false;

  for (let attempt = 0; attempt < 3; attempt++) {
    const url = new URL(setting("DISCORD_WEBHOOK_URL"));
    url.searchParams.set("wait", "true");
    const body = { username: "DevFlow Bot", allowed_mentions: { parse: [] } };
    if (content) body.content = content.slice(0, 1900);
    if (embed) body.embeds = [embed];
    if (threadId) url.searchParams.set("thread_id", threadId);
    else if (!plain) body.thread_name = (threadName || `#${task.issue} ${task.title}`).slice(0, 95);

    let res, json;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      json = await res.json().catch(() => ({}));
    } catch {
      await sleep(400 * (attempt + 1));
      continue;
    }
    if (res.ok) {
      if (plain) return { discord: { mode: "plain" } };
      return { discord: { mode: "thread", thread_id: threadId || json.channel_id } };
    }
    if (res.status === 429) {
      await sleep(Math.min((json.retry_after || 1) * 1000, 10_000));
      continue;
    }
    if (res.status >= 500) {
      await sleep(400 * (attempt + 1));
      continue;
    }
    // Text channel or forum? Discord tells us; switch once and send again.
    if (!switched && ((body.thread_name && json.code === NOT_A_FORUM) || (plain && json.code === FORUM_NEEDS_THREAD))) {
      plain = !plain;
      switched = true;
      attempt--;
      continue;
    }
    const note = `Discord error ${res.status}`;
    // 400 = this message is bad, deleted ticket = nowhere to post it. Anything else is a webhook problem: keep it.
    if (res.status === 400 || (threadId && json.code === UNKNOWN_CHANNEL)) return { note: note + " (message nahi gaya)" };
    return { retryLater: true, note: note + " (webhook check karein)" };
  }
  return { retryLater: true, note: "Discord tak pohanch nahi hui" };
}
