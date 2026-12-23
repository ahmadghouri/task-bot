// Where the dashboard listens and which addresses a browser may use for it.
import { setting } from "../../env.js";
import { BotError } from "../../errors.js";

const DEFAULT_PORT = 4781;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);
const wrong = (message) => new BotError("DASHBOARD_CONFIG", `${message} Dashboard start nahi hua. Tafseel: docs/DASHBOARD.md`);

function readPort() {
  const text = setting("DASHBOARD_PORT").trim();
  if (!text) return DEFAULT_PORT;
  if (!/^\d{1,5}$/.test(text) || Number(text) < 1 || Number(text) > 65535) throw wrong("DASHBOARD_PORT 1 se 65535 tak ka number hona chahiye.");
  return Number(text);
}

function readOrigin() {
  const text = setting("DASHBOARD_ORIGIN").trim();
  if (!text) return null;
  const url = URL.canParse(text) ? new URL(text) : null;
  // Plain http would send the password and the cookie readable over the network.
  if (url?.protocol !== "https:" || url.pathname !== "/" || url.search || url.hash || url.username) throw wrong("DASHBOARD_ORIGIN sirf https ka pata ho, e.g. https://dashboard.example.com.");
  return url.origin;
}

export function readDashboardConfig() {
  const host = (setting("DASHBOARD_HOST").trim() || "127.0.0.1").toLowerCase();
  const port = readPort();
  const origin = readOrigin();
  const remote = setting("DASHBOARD_ALLOW_REMOTE").trim().toLowerCase() === "true";
  if (!remote && !LOOPBACK.has(host)) throw wrong("DASHBOARD_HOST is PC se bahar ka pata hai. Us ke liye DASHBOARD_ALLOW_REMOTE=true bhi likhna zaroori hai.");
  if (!remote && origin) throw wrong("DASHBOARD_ORIGIN ke saath DASHBOARD_ALLOW_REMOTE=true bhi likhna zaroori hai.");
  if (remote && !origin) throw wrong("DASHBOARD_ALLOW_REMOTE ke saath DASHBOARD_ORIGIN bhi likhna zaroori hai.");
  return { host, port, origin };
}

// Host header -> origin. A page on another domain that points its DNS at this PC is not in the list.
export function allowedHosts({ port, origin }) {
  const hosts = new Map([...LOOPBACK].map((h) => (h.includes(":") ? `[${h}]:${port}` : `${h}:${port}`)).map((h) => [h, `http://${h}`]));
  if (port === 80) for (const h of ["127.0.0.1", "localhost", "[::1]"]) hosts.set(h, `http://${h}`);
  if (origin) hosts.set(new URL(origin).host, origin);
  return hosts;
}
