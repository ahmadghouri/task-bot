// The only address of a preview: one loopback port in front of all its services. Same origin for frontend and API, so the
// link also works on a phone. It knows when the preview was last used, and keeps the dashboard's cookies away from it.
import http from "node:http";
import { DEVICE, SESSION } from "../dashboard/server/cookies.js";
import { BotError } from "../errors.js";

const HOP = ["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade", "proxy-connection"];
// Cookies do not know ports: on the phone the dashboard has the same host name as the preview.
const OWN_COOKIE = new RegExp(`^\\s*(${SESSION}|${DEVICE})\\s*(=|$)`, "i");
// These would act on the dashboard too, because it may share the host name.
const NOT_BACK = new Set(["clear-site-data", "strict-transport-security", "public-key-pins"]);

function withoutHops(headers) {
  const drop = new Set([...HOP, ...String(headers.connection ?? "").toLowerCase().split(",").map((s) => s.trim())]);
  return Object.fromEntries(Object.entries(headers).filter(([k]) => !drop.has(k)));
}

function requestHeaders(req, origin, port) {
  const headers = withoutHops(req.headers);
  for (const name of Object.keys(headers)) if (/^(tailscale-|x-forwarded-|forwarded$)/.test(name)) delete headers[name];
  const cookies = (headers.cookie ?? "").split(";").filter((c) => c.trim() && !OWN_COOKIE.test(c)).join(";").trim();
  if (cookies) headers.cookie = cookies;
  else delete headers.cookie;
  // Dev servers refuse host names they do not know; for them the request comes from localhost.
  headers.host = `localhost:${port}`;
  if (headers.origin === origin) headers.origin = `http://localhost:${port}`;
  const outer = new URL(origin);
  return { ...headers, "x-forwarded-host": outer.host, "x-forwarded-proto": outer.protocol.slice(0, -1) };
}

function responseHeaders(res, origin, services) {
  const headers = Object.fromEntries(Object.entries(withoutHops(res.headers)).filter(([k]) => !NOT_BACK.has(k)));
  if (headers["set-cookie"]) headers["set-cookie"] = headers["set-cookie"].filter((c) => !OWN_COOKIE.test(c));
  const local = headers.location?.match(/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):(\d+)(?=\/|$)/i);
  if (local && services.some((s) => s.port === Number(local[1]))) headers.location = origin + (headers.location.slice(local[0].length) || "/");
  return { ...headers, "x-robots-tag": "noindex" };
}

const plain = (res, status, text, headers = {}) => {
  if (res.headersSent) return res.destroy();
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(text);
};

// services: [{ port, host, path }]. The first of `origins` is the local link; others are added when they exist.
export async function openGateway({ port, origin, services }) {
  const origins = new Map([[new URL(origin).host, origin]]);
  const sockets = new Set();
  let used = Date.now();
  const routes = services.map((s) => ({ ...s, prefix: s.path?.replace(/\/+$/, "") ?? "" })).sort((a, b) => b.prefix.length - a.prefix.length);
  const routeOf = (url) => {
    const at = url.split(/[?#]/)[0];
    return routes.find((r) => !r.prefix || at === r.prefix || at.startsWith(`${r.prefix}/`));
  };
  const outward = (req) => origins.get((req.headers.host ?? "").toLowerCase());
  const options = (req, to, from) => ({ host: to.host, port: to.port, method: req.method, path: req.url, headers: requestHeaders(req, from, to.port), agent: false });

  const server = http.createServer({ headersTimeout: 15_000, requestTimeout: 0 }, (req, res) => {
    const from = outward(req);
    if (!from) {
      // On 127.0.0.1 the browser would send the dashboard's cookies along, so the preview has a host name of its own.
      const local = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(req.headers.host ?? "") && req.url.startsWith("/") && !req.url.startsWith("//");
      return local ? plain(res, 307, "", { Location: origin + req.url }) : plain(res, 403, "This address does not belong to the preview.");
    }
    if (!req.url.startsWith("/")) return plain(res, 400, "Bad request.");
    used = Date.now();
    const to = routeOf(req.url);
    const out = http.request(options(req, to, from), (back) => {
      res.writeHead(back.statusCode, responseHeaders(back, from, services));
      back.pipe(res);
      back.on("error", () => res.destroy());
    });
    out.on("error", () => plain(res, 502, "The preview does not answer right now. See its log on the Task Bot dashboard."));
    res.on("close", () => out.destroy());
    req.on("error", () => out.destroy());
    req.pipe(out);
  });

  // WebSocket (hot reload). An open one alone does not count as use: a forgotten tab must not keep the preview alive.
  server.on("upgrade", (req, socket, head) => {
    const from = outward(req);
    socket.on("error", () => socket.destroy());
    if (!from || !req.url.startsWith("/")) return socket.destroy();
    const to = routeOf(req.url);
    const o = options(req, to, from);
    const out = http.request({ ...o, headers: { ...o.headers, connection: "Upgrade", upgrade: req.headers.upgrade ?? "websocket" } });
    out.on("upgrade", (back, other, first) => {
      const lines = Object.entries({ ...responseHeaders(back, from, services), connection: "Upgrade", upgrade: back.headers.upgrade ?? "websocket" });
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.flatMap(([k, v]) => [v].flat().map((x) => `${k}: ${x}\r\n`)).join("")}\r\n`);
      if (first.length) socket.write(first);
      if (head.length) other.write(head);
      sockets.add(other);
      other.on("error", () => socket.destroy()).on("close", () => { sockets.delete(other); socket.destroy(); });
      socket.on("close", () => other.destroy());
      other.pipe(socket).pipe(other);
    });
    out.on("response", () => socket.destroy()).on("error", () => socket.destroy());
    out.end();
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  server.on("clientError", (e, socket) => socket.destroy());
  server.maxConnections = 256;

  await new Promise((resolve, reject) => {
    server.once("error", (e) => reject(e.code === "EADDRINUSE" ? new BotError("PREVIEW_PORT_BUSY", `Port ${port} koi aur program istemal kar raha hai. Usay band karein, phir preview dobara chalayein.`) : e));
    server.listen(port, "127.0.0.1", resolve);
  });
  server.on("error", () => {});
  return {
    allow: (more) => origins.set(new URL(more).host, more),
    lastUsed: () => used,
    async close() {
      const closed = new Promise((r) => server.close(r));
      for (const s of sockets) s.destroy();
      await closed;
    },
  };
}
