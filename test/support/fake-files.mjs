import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";

export const realFetch = globalThis.fetch; // mock.mjs replaces it
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "taskbot-hook-"));
const file = (process.env.FAKE_DB = path.join(dir, "db.json"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));

// If the real gh were ever started by mistake, it could reach nobody and would have no account.
Object.assign(process.env, { HTTPS_PROXY: "http://127.0.0.1:9", HTTP_PROXY: "http://127.0.0.1:9", NO_PROXY: "", GH_CONFIG_DIR: dir, GH_TOKEN: "none" });

export const read = () => JSON.parse(fs.readFileSync(file, "utf8"));
export const edit = (fn) => { const d = read(); fn(d); fs.writeFileSync(file, JSON.stringify(d)); };
fs.writeFileSync(file, JSON.stringify({ issues: [], prs: [], comments: [], discord: { sent: [], edits: [] }, fail: {} }));
