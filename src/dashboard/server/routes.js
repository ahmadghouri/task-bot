// The list of routes. A route that breaks the contract stops the server from starting.
import { isRole } from "./access.js";

const FIELDS = ["method", "path", "role", "numbers", "booleans", "lists", "handler"];
const OWN = ["/api/session", "/api/login", "/api/logout"]; // answered by the server itself
const isNames = (v) => Array.isArray(v) && v.every((n) => typeof n === "string");

function check(route) {
  const fail = (why) => { throw new Error(`Dashboard route ${route?.method} ${route?.path}: ${why}`); };
  if (!route || typeof route !== "object") fail("is not an object");
  const unknown = Object.keys(route).find((k) => !FIELDS.includes(k));
  if (unknown) fail(`unknown field '${unknown}'`);
  if (!["GET", "POST", "PATCH"].includes(route.method)) fail("method must be GET, POST or PATCH");
  if (!/^\/api(\/[a-z0-9-]+|\/:[a-zA-Z]+)+$/.test(route.path ?? "")) fail("bad path");
  if (OWN.includes(route.path)) fail("this path belongs to the server");
  if (!isRole(route.role)) fail("role is missing or unknown");
  if (typeof route.handler !== "function") fail("handler is missing");
  for (const name of ["numbers", "booleans", "lists"]) if (!isNames(route[name] ?? [])) fail(`${name} must be a list of names`);
}

export function createRouter(routes) {
  const seen = new Set();
  const table = routes.map((route) => {
    check(route);
    const key = `${route.method} ${route.path.replace(/:[a-zA-Z]+/g, ":")}`;
    if (seen.has(key)) throw new Error(`Dashboard route ${key} is registered twice`);
    seen.add(key);
    return { numbers: [], booleans: [], lists: [], ...route, parts: route.path.split("/") };
  });
  // Fixed names win over :id
  const params = (r) => r.parts.filter((p) => p.startsWith(":")).length;
  table.sort((a, b) => params(a) - params(b));

  function values(route, parts) {
    if (route.parts.length !== parts.length) return null;
    const found = {};
    for (const [i, part] of route.parts.entries()) {
      if (part.startsWith(":") && parts[i]) found[part.slice(1)] = parts[i];
      else if (part !== parts[i]) return null;
    }
    return found;
  }

  // -> { route, params } | { otherMethod: true } | null
  return function match(method, pathname) {
    const parts = pathname.split("/");
    let otherMethod = false;
    for (const route of table) {
      const params = values(route, parts);
      if (params && route.method === method) return { route, params };
      otherMethod ||= Boolean(params);
    }
    return otherMethod ? { otherMethod } : null;
  };
}
