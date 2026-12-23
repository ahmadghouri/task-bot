// A dashboard on a free port with small fixture routes, and a browser-like client for it.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createAccount } from "../../src/dashboard/server/accounts.js";
import { createDashboard } from "../../src/dashboard/server/app.js";
import { User } from "../../src/models/index.js";

export const PASSWORD = "correct horse battery";
let n = 0;
export async function addUser(role = "owner", more = {}) {
  const email = `u${++n}@example.com`;
  const { id } = await createAccount({ email, role, password: PASSWORD });
  await User.updateOne({ _id: id }, { $set: more });
  return { id, email };
}

export function makeDist(t, files = { "index.html": "<h1>page</h1>", "assets/app-1.js": "run()", ".secret.txt": "HIDDEN", "notes.log": "HIDDEN" }) {
  const box = fs.mkdtempSync(path.join(os.tmpdir(), "taskbot-dist-"));
  const dist = path.join(box, "dist");
  fs.writeFileSync(path.join(box, "outside.txt"), "OUTSIDE");
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dist, name)), { recursive: true });
    fs.writeFileSync(path.join(dist, name), text);
  }
  t.after(() => fs.rmSync(box, { recursive: true, force: true }));
  return { box, dist };
}

export async function startDashboard(t, { routes = [], dist = "none", login, config = { origin: null } } = {}) {
  const { server } = await createDashboard({ routes, dist, login, config });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;

  // node:http and not fetch: it sends any path, Host and Origin exactly as written.
  const send = (method, target, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: target, headers, agent: false }, async (res) => {
      let text = "";
      for await (const chunk of res.setEncoding("utf8")) text += chunk;
      const json = /json/.test(res.headers["content-type"]) && text ? JSON.parse(text) : null;
      resolve({ status: res.statusCode, headers: res.headers, text, json, code: json?.error?.code });
    });
    req.on("error", reject);
    req.end(typeof body === "string" ? body : body && JSON.stringify(body));
  });

  function browser() {
    const b = { cookies: {}, csrf: null };
    b.send = async (method, target, body, headers = {}) => {
      const cookie = Object.entries(b.cookies).map(([k, v]) => `${k}=${v}`).join("; ");
      const res = await send(method, target, { body, headers: { ...(cookie && { Cookie: cookie }), ...(method !== "GET" && { Origin: origin, "Content-Type": "application/json", "X-CSRF-Token": b.csrf ?? "" }), ...headers } });
      for (const line of res.headers["set-cookie"] ?? []) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
        if (value) b.cookies[name] = value; else delete b.cookies[name];
      }
      return res;
    };
    b.get = (target, headers) => b.send("GET", target, undefined, headers);
    b.login = async (email, password = PASSWORD, headers) => {
      const res = await b.send("POST", "/api/login", { email, password }, headers);
      if (res.status === 200) b.csrf = res.json.csrf;
      return res;
    };
    return b;
  }
  const signedIn = async (role, more) => {
    const user = await addUser(role, more);
    const b = browser();
    if ((await b.login(user.email)).status !== 200) throw new Error("fixture login failed");
    return Object.assign(b, { user });
  };
  return { origin, port, send, browser, signedIn };
}
