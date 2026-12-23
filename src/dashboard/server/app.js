// The http server of the dashboard. It shares nothing with the webhook server, which may be open to the internet.
import http from "node:http";
import { createApi } from "./api.js";
import { allowedHosts } from "./config.js";
import { describeError, HttpError } from "./errors.js";
import { requireHost } from "./guards.js";
import { createStatic } from "./static.js";

// Inline styles are allowed because shadcn/ui parts (charts, dialogs, toasts) add <style> elements while running.
// Inline scripts are not: only files of the build may run.
const HEADERS = {
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Cache-Control": "no-store",
};

function send(req, res, { status, headers, body }) {
  if (res.headersSent || res.destroyed) return;
  res.writeHead(status, { ...HEADERS, ...headers, "Content-Length": Buffer.byteLength(body) });
  res.end(req.method === "HEAD" ? undefined : body);
}
const json = (answer) => ({ ...answer, body: JSON.stringify(answer.body), headers: { ...answer.headers, "Content-Type": "application/json; charset=utf-8" } });

// The port is read from the server itself: tests listen on a free one.
export async function createDashboard({ routes, dist, config, login }) {
  const api = createApi({ routes, login });
  const pages = await createStatic(dist);
  let hosts;

  async function handle(req, res) {
    try {
      hosts ??= allowedHosts({ ...config, port: server.address().port });
      const origin = requireHost(req, hosts);
      // Only a plain path: "//host/x" or "http://host/x" would be read as another address.
      if (!/^\/(?!\/)/.test(req.url) || !URL.canParse(req.url, "http://local")) throw new HttpError(400, "PATH_INVALID", "Pata sahi nahi.");
      const url = new URL(req.url, "http://local");
      if (/^\/api(\/|$)/.test(url.pathname)) return send(req, res, json(await api(req, url, origin)));
      send(req, res, await pages.serve(req, req.url.split(/[?#]/)[0]));
    } catch (e) {
      const { status, code, message, headers } = describeError(e);
      if (code === "BUILD_MISSING") send(req, res, { status, headers: { "Content-Type": "text/plain; charset=utf-8" }, body: message });
      else send(req, res, json({ status, headers, body: { error: { code, message } } }));
    }
  }

  const server = http.createServer({ headersTimeout: 10_000, requestTimeout: 30_000, maxHeaderSize: 16 * 1024 }, handle);
  return { server, isBuilt: pages.isBuilt, missing: pages.missing };
}
