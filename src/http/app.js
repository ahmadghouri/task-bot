// A small router on node:http. A route is `async (req, url) => ({ status, body })`; the body is sent as JSON.
import http from "node:http";
import { redact } from "../redact.js";
import { HttpError } from "./body.js";

function reply(req, res, { status = 200, body = {}, headers = {} }) {
  if (res.destroyed) return;
  const unread = !req.complete; // refused before the whole body arrived
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers, ...(unread && { Connection: "close" }) });
  res.end(JSON.stringify(body));
  if (!unread) return;
  // Closing at once could lose the answer while the client is still sending.
  req.resume();
  setTimeout(() => req.destroy(), 1000).unref();
}

// routes: { "/path": { GET: handler, POST: handler } }
export function createApp(routes) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const methods = Object.hasOwn(routes, url.pathname) && routes[url.pathname];
      if (!methods) return reply(req, res, { status: 404, body: { error: "not_found" } });
      const handler = Object.hasOwn(methods, req.method) && methods[req.method];
      if (!handler) return reply(req, res, { status: 405, body: { error: "method_not_allowed" }, headers: { Allow: Object.keys(methods).join(", ") } });
      reply(req, res, await handler(req, url));
    } catch (e) {
      const expected = e instanceof HttpError;
      if (!expected) console.error(`[task-bot] ${req.method} request fail: ${redact(e.message)}`);
      reply(req, res, { status: expected ? e.status : 500, body: { error: expected ? e.message : "internal" } });
    }
  });
  server.maxConnections = 50; // each one may hold a body of a few MB before its signature is checked
  server.requestTimeout = 20_000;
  server.headersTimeout = 10_000;
  return server;
}
