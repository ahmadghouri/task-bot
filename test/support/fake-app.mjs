// Stands in for a project's dev server. Usage: fake-app.mjs <mode> [value]. Listens on PORT like a real one.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";

const [mode, value] = process.argv.slice(2);
const port = Number(process.env.PORT);
const forever = "setInterval(() => {}, 1000)";

const server = http.createServer((req, res) => {
  if (req.url === "/redirect") return res.writeHead(302, { Location: `http://localhost:${port}/next`, "Set-Cookie": ["taskbot_session=x; Path=/", "app=1"], "Clear-Site-Data": '"cookies"', "Strict-Transport-Security": "max-age=9" }).end();
  if (req.url === "/crash") return process.exit(3);
  const chunks = [];
  req.on("data", (d) => chunks.push(d)).on("end", () => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ mode, url: req.url, method: req.method, headers: req.headers, body: Buffer.concat(chunks).toString(), env: process.env, cwd: process.cwd() }));
  });
});
server.on("upgrade", (req, socket) => {
  socket.write("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n");
  socket.on("error", () => {}).pipe(socket);
});

if (mode === "setup") {
  fs.writeFileSync(value, "done");
} else if (mode === "fail") {
  console.error(value);
  process.exitCode = 5;
} else if (mode === "silent") {
  setInterval(() => {}, 1000);
} else if (mode === "open") {
  // also reachable under an address that is not 127.0.0.1, like a server that listens on every interface
  server.listen(port, "127.0.0.1", () => http.createServer(server.listeners("request")[0]).listen(port, "127.0.0.2"));
} else {
  if (mode === "tree") {
    // a grandchild whose parent has gone, as dev tools leave behind
    const inner = `const c = require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(forever)}], { stdio: "ignore", detached: true, windowsHide: true }); c.unref(); require("fs").writeFileSync(${JSON.stringify(value)}, JSON.stringify([${process.pid}, c.pid])); setTimeout(() => process.exit(), Number(process.env.LEAVE_MS || 600000))`;
    spawn(process.execPath, ["-e", inner], { stdio: "ignore", windowsHide: true });
  }
  console.log(`${mode} ready, password=${process.env.DB_PASSWORD}`);
  server.listen(port); // no address given, as most apps do
}
