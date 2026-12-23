// Outbox: a message is stored with the task first, then sent. A crash or outage delays it, never loses it.
import { randomUUID } from "node:crypto";
import { setting } from "./env.js";
import { redact } from "./redact.js";
import { loadState, updateState, withLock } from "./state.js";
import { sleep } from "./util.js";

const FORUM_NEEDS_THREAD = 220001;
const NOT_A_FORUM = 220003;
const UNKNOWN_CHANNEL = 10003;

// Call inside updateState(), together with the change the message is about.
export function enqueue(state, branch, payload) {
  if (!setting("DISCORD_WEBHOOK_URL")) return;
  (state.discord_queue ||= []).push({ id: randomUUID(), branch, payload: redact(payload), ts: Date.now() });
}

export async function notify(repo, branch, payload) {
  await updateState(repo, (s) => enqueue(s, branch, payload));
  return flush(repo);
}

export async function flush(repo) {
  if (!setting("DISCORD_WEBHOOK_URL")) return "DISCORD_WEBHOOK_URL set nahi (.env), Discord skip";
  try {
    return await withLock(repo, "discord", 30_000, () => flushLocked(repo));
  } catch (e) {
    return `queue mein hai (${e.message})`;
  }
}

async function flushLocked(repo) {
  let rejected = "";
  for (;;) {
    const state = loadState(repo);
    const item = state.discord_queue?.[0];
    if (!item) return rejected || "done";
    const r = await send(state.tasks[item.branch] || {}, item);
    if (r.retryLater)
      return `${r.note}. ${state.discord_queue.length} message queue mein, agli dafa khud jayega`;
    if (r.note) rejected = r.note;
    await updateState(repo, (s) => {
      s.discord_queue.shift(); // only the holder of the discord lock removes items
      if (s.tasks[item.branch]) Object.assign(s.tasks[item.branch], r.task);
      if (r.note) s.discord_last_error = { ts: Date.now(), note: r.note };
    });
  }
}

async function send(task, { branch, payload }) {
  const { content, embed, threadName } = payload;
  let threadId = task.discord_thread_id;
  let plain = task.discord_mode === "plain";
  let switched = false;

  for (let attempt = 0; attempt < 3; attempt++) {
    const url = new URL(setting("DISCORD_WEBHOOK_URL"));
    url.searchParams.set("wait", "true");
    const body = { username: "DevFlow Bot", allowed_mentions: { parse: [] } };
    if (content) body.content = content.slice(0, 1900);
    if (embed) body.embeds = [embed];
    if (threadId) url.searchParams.set("thread_id", threadId);
    else if (!plain) body.thread_name = (threadName || (task.issue ? `#${task.issue} ${task.title}` : branch)).slice(0, 95);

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
      const found = {};
      if (plain) found.discord_mode = "plain";
      else {
        found.discord_mode = "thread";
        if (!threadId && json.channel_id) found.discord_thread_id = json.channel_id;
      }
      return { task: found };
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
    if (res.status === 400 || (threadId && json.code === UNKNOWN_CHANNEL)) return { note: note + " (message nahi gaya)", task: {} };
    return { retryLater: true, note: note + " (webhook check karein)" };
  }
  return { retryLater: true, note: "Discord tak pohanch nahi hui" };
}
