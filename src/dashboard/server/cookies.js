// The two cookies of the dashboard. Scripts in the page can read neither.
export const SESSION = "taskbot_session";
export const DEVICE = "taskbot_device";

export function readCookies(header = "") {
  const found = {};
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    const name = part.slice(0, at).trim();
    if (at > 0 && (name === SESSION || name === DEVICE)) found[name] ??= part.slice(at + 1).trim();
  }
  return found;
}

// maxAge 0 removes the cookie.
export const cookie = (name, value, { maxAge, secure }) =>
  `${name}=${value}; Path=/; Max-Age=${Math.floor(maxAge / 1000)}; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
