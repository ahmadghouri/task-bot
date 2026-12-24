// Everything under /api. Without a valid session only the login answers.
import { requireRole, visibleProjects } from "./access.js";
import { createRefusalAudit, writeAudit } from "./audit.js";
import { cookie, DEVICE, readCookies, SESSION } from "./cookies.js";
import { describeError, HttpError } from "./errors.js";
import { requireCsrf, requireSameOrigin } from "./guards.js";
import { createLogin, DEVICE_MS } from "./login.js";
import { readJsonBody, readQuery } from "./params.js";
import { createRouter } from "./routes.js";
import { csrfToken, endSession, findSessionUser, SESSION_MS } from "./sessions.js";

const notAllowed = (allow) => new HttpError(405, "METHOD_NOT_ALLOWED", "Yeh tareeqa yahan nahi chalta.", { Allow: allow });
const sessionBody = (user, token) => ({ user: { id: String(user._id), email: user.email, role: user.role }, csrf: csrfToken(token) });

export function createApi({ routes, login: limits }) {
  const match = createRouter(routes);
  const login = createLogin(limits);
  const auditRefusal = createRefusalAudit();

  async function signIn(req, ctx, { origin, cookies, secure }) {
    if (req.method !== "POST") throw notAllowed("POST");
    ctx.action = "login";
    requireSameOrigin(req, origin, { changes: true });
    const body = await readJsonBody(req);
    const { user, token, device } = await login(body, { address: req.socket.remoteAddress ?? "", device: cookies[DEVICE], oldToken: cookies[SESSION], ctx });
    await writeAudit({ action: "login", actor: user });
    return {
      body: sessionBody(user, token),
      headers: { "Set-Cookie": [cookie(SESSION, token, { maxAge: SESSION_MS, secure }), cookie(DEVICE, device, { maxAge: DEVICE_MS, secure })] },
    };
  }

  async function signOut(req, ctx, { origin, token, secure }) {
    if (req.method !== "POST") throw notAllowed("POST");
    ctx.action = "logout";
    requireSameOrigin(req, origin, { changes: true });
    requireCsrf(req, token);
    await endSession(token);
    await writeAudit({ action: "logout", actor: ctx.actor });
    return { body: { ok: true }, headers: { "Set-Cookie": cookie(SESSION, "", { maxAge: 0, secure }) } };
  }

  async function callRoute(req, ctx, url, { origin, token }) {
    const found = match(req.method, url.pathname);
    if (!found) throw new HttpError(404, "NOT_FOUND", "Yeh pata maujood nahi.");
    if (found.otherMethod) throw notAllowed("GET, POST, PATCH");
    const { route, params } = found;
    const changes = route.method !== "GET";
    ctx.action = `${route.method} ${route.path}`;
    ctx.changes = changes;
    requireSameOrigin(req, origin, { changes });
    if (changes) requireCsrf(req, token);
    requireRole(ctx.actor, route.role);
    if (changes && url.search) throw new HttpError(400, "INVALID_PARAMS", "Values URL mein nahi, JSON mein bhejein.");
    const given = changes ? await readJsonBody(req) : readQuery(route, url.searchParams);
    const projects = await visibleProjects(ctx.actor);
    return { body: (await route.handler({ projects, actor: ctx.actor }, { ...given, ...params })) ?? null };
  }

  async function answer(req, url, origin, ctx) {
    const cookies = readCookies(req.headers.cookie);
    const secure = origin.startsWith("https:");
    if (url.pathname === "/api/login") return signIn(req, ctx, { origin, cookies, secure });
    const token = cookies[SESSION];
    ctx.actor = await findSessionUser(token);
    if (!ctx.actor) throw new HttpError(401, "UNAUTHENTICATED", "Pehle login karein.");
    if (url.pathname === "/api/logout") return signOut(req, ctx, { origin, token, secure });
    if (url.pathname !== "/api/session") return callRoute(req, ctx, url, { origin, token });
    if (req.method !== "GET") throw notAllowed("GET");
    requireSameOrigin(req, origin, { changes: false });
    return { body: sessionBody(ctx.actor, token) };
  }

  // -> { status, body, headers }
  return async function api(req, url, origin) {
    const ctx = { actor: null, action: null, changes: false };
    try {
      return { status: 200, headers: {}, ...(await answer(req, url, origin, ctx)) };
    } catch (e) {
      const { status, code, message, headers = {} } = describeError(e);
      if (code === "LOGIN_FAILED") await writeAudit({ ...ctx, code });
      else if (ctx.action && (ctx.changes || status === 403 || status === 429)) await auditRefusal({ ...ctx, code });
      return { status, headers, body: { error: { code, message } } };
    }
  };
}
