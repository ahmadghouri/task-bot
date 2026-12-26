// Puts the HTTP server, the webhook queue and the background worker together. Used by server.js and the tests.
import { once } from "node:events";
import mongoose from "mongoose";
import { connectDb } from "../db/connection.js";
import { setting } from "../env.js";
import { BotError } from "../errors.js";
import { incidentIntake } from "../incidents/intake.js";
import { incidentQueue, incidentRound } from "../incidents/process.js";
import { githubWebhook } from "../webhooks/github.js";
import { eventQueue } from "../webhooks/queue.js";
import { startWorker } from "../workers/background.js";
import { JOBS } from "../workers/jobs.js";
import { createApp } from "./app.js";

const DEFAULT_PORT = 4780;

function health() {
  const ok = mongoose.connection.readyState === 1;
  return { status: ok ? 200 : 503, body: { ok } };
}

export async function startServer({ host = setting("HOST") || "127.0.0.1", port = setting("PORT") || DEFAULT_PORT } = {}) {
  const wanted = Number(port);
  if (!Number.isInteger(wanted) || wanted < 0 || wanted > 65535) throw new BotError("PORT_INVALID", `PORT ghalat hai: ${port}`);
  const queue = eventQueue();
  const incidents = incidentQueue();
  const server = createApp({
    "/health": { GET: async () => health() },
    "/webhooks/github": { POST: githubWebhook(() => queue.run()) },
    "/incidents": { POST: incidentIntake(() => incidents.run()) },
  });
  server.listen(wanted, host);
  await once(server, "listening");
  connectDb().catch((e) => console.error(`[task-bot] ${e.message}`)); // the worker and every webhook try again
  const stopWorker = startWorker([queue.run, incidents.run, incidentRound, ...JOBS]); // also picks up what an earlier run left behind

  return {
    url: `http://${host.includes(":") ? `[${host}]` : host}:${server.address().port}`,
    async close() {
      server.close();
      server.closeIdleConnections();
      await Promise.all([queue.stop(), incidents.stop(), stopWorker()]);
      server.closeAllConnections();
    },
  };
}
