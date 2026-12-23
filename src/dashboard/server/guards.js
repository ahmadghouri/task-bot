// Checks on where a request comes from, before anything else is looked at.
import { HttpError } from "./errors.js";
import { csrfMatches } from "./sessions.js";

// DNS rebinding: the browser sends the name of the attacker's domain here. -> the origin that belongs to this host
export function requireHost(req, hosts) {
  const origin = hosts.get((req.headers.host ?? "").toLowerCase());
  if (!origin) throw new HttpError(403, "HOST_REFUSED", "Is pate se dashboard nahi khulta.");
  return origin;
}

// Other programs on this PC count as the "same site" for the cookie, so the origin itself is checked too.
export function requireSameOrigin(req, origin, { changes }) {
  const from = req.headers["sec-fetch-site"];
  if (from && from !== "same-origin" && (changes || from !== "none")) throw new HttpError(403, "ORIGIN_REFUSED", "Request kisi doosri website se aayi hai.");
  if (changes && req.headers.origin !== origin) throw new HttpError(403, "ORIGIN_REFUSED", "Request kisi doosri website se aayi hai.");
}

export function requireCsrf(req, token) {
  if (!csrfMatches(token, req.headers["x-csrf-token"])) throw new HttpError(403, "CSRF_FAILED", "Page purana ho gaya. Refresh kar ke dobara karein.");
}
