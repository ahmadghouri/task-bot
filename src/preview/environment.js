// What the processes of a preview are given: a short list of system variables, the owner's test values, and their ports.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentEnvironment } from "../runner/environment.js";

const LOOPBACK = fileURLToPath(new URL("./loopback.cjs", import.meta.url)).split(path.sep).join("/");
const AGENT_ONLY = /^(CLAUDE_|ENABLE_CLAUDEAI|DISABLE_AUTOUPDATER)/;

export function baseEnvironment() {
  return Object.fromEntries(Object.entries(agentEnvironment()).filter(([k]) => !AGENT_ONLY.test(k)));
}

// ${PORT} and ${PREVIEW_...} are filled in here, so a command looks the same on every system. Other names stay as they are.
const fill = (text, vars) => text.replace(/\$\{(\w+)\}/g, (all, name) => vars[name] ?? all);

export function serviceCommand(service, { ports, origin, fileValues }) {
  const vars = { HOST: "127.0.0.1", PREVIEW_ORIGIN: origin };
  for (const [name, port] of Object.entries(ports)) {
    vars[`PREVIEW_PORT_${name.toUpperCase()}`] = String(port);
    vars[`PREVIEW_URL_${name.toUpperCase()}`] = `http://127.0.0.1:${port}`;
  }
  if (service.name) vars.PORT = String(ports[service.name]);
  const own = Object.fromEntries(Object.entries(service.env ?? {}).map(([k, v]) => [k, fill(v, vars)]));
  const env = { ...baseEnvironment(), CI: "true", BROWSER: "none", ...fileValues, ...own, ...vars };
  env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ""} --require "${LOOPBACK}"`.trim();
  return { command: fill(service.command, vars), env };
}

// Output is shown on the dashboard, so the owner's test secrets are taken out of it.
export function secretsOf(values) {
  return Object.entries(values).filter(([k, v]) => v.length >= 6 && /pass|secret|token|key|cred|auth|uri|url|dsn/i.test(k)).map(([, v]) => v).sort((a, b) => b.length - a.length);
}
