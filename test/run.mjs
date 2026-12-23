// Starts a private MongoDB replica set in a temp folder, runs the tests, removes it. Never uses your own server.
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";

function findMongod() {
  if (process.env.TEST_MONGOD) return process.env.TEST_MONGOD;
  const base = "C:/Program Files/MongoDB/Server";
  if (process.platform === "win32" && fs.existsSync(base)) {
    const found = fs.readdirSync(base).sort((a, b) => parseFloat(b) - parseFloat(a)).map((v) => `${base}/${v}/bin/mongod.exe`).find((f) => fs.existsSync(f));
    if (found) return found;
  }
  return "mongod";
}
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => r(port)); }); });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "taskbot-mongo-"));
const port = await freePort();
const mongod = spawn(findMongod(), ["--dbpath", dir, "--port", String(port), "--bind_ip", "127.0.0.1", "--replSet", "test", "--wiredTigerCacheSizeGB", "0.25", "--quiet"], { stdio: "ignore", windowsHide: true });
const exited = new Promise((r) => mongod.on("exit", r).on("error", (e) => { console.error("mongod start nahi hua:", e.message); r(); }));
let code = 1;
try {
  const url = `mongodb://127.0.0.1:${port}`;
  const c = await mongoose.createConnection(`${url}/admin?directConnection=true`, { serverSelectionTimeoutMS: 20_000 }).asPromise();
  await c.db.admin().command({ replSetInitiate: { _id: "test", members: [{ _id: 0, host: `127.0.0.1:${port}` }] } });
  while (!(await c.db.admin().command({ hello: 1 })).isWritablePrimary) await new Promise((r) => setTimeout(r, 100));
  await c.close();
  const files = process.argv.slice(2);
  const child = spawn(process.execPath, ["--test", ...(files.length ? files : ["test/*.test.js"])], { stdio: "inherit", env: { ...process.env, TEST_MONGO: url } });
  code = await new Promise((r) => child.on("exit", (c) => r(c ?? 1)));
} finally {
  mongod.kill();
  await exited;
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
}
process.exit(code);
