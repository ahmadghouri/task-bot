import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { runShell } from "../src/exec.js";
import { mergeIssueBody, tickItems } from "../src/github.js";
import { redact } from "../src/redact.js";
import { slugify } from "../src/util.js";

test("redact hides secrets", () => {
  process.env.TASKBOT_TEST_TOKEN = "plain-looking-value";
  for (const [text, secret] of [
    ["DB_PASSWORD=hunter2", "hunter2"], ['{"apiKey": "abc"}', "abc"], ["Authorization: Bearer abcdefghijklmnop", "abcdefghijklmnop"],
    ["postgres://bob:s3cret@db/x", "s3cret"], ["ghp_" + "a1".repeat(15), "a1a1"], ["password: hunter22", "hunter22"], ["got plain-looking-value", "plain-looking"],
    ["https://discord.com/api/webhooks/1/abc", "/1/abc"], ["-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----", "MIIabc"],
  ]) assert.ok(!redact(text).includes(secret), text);
});
test("redact hides secrets that are only in the .env file", (t) => {
  const read = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (file, ...rest) => (path.basename(String(file)) === ".env" ? 'GITHUB_WEBHOOK_SECRET="only-in-the-file"\nPORT=4780\n' : read(file, ...rest)));
  assert.equal(redact("signed with only-in-the-file on 4780"), "signed with [REDACTED] on 4780");
  assert.deepEqual(redact({ a: ["only-in-the-file"] }), { a: ["[REDACTED]"] });
});
test("redact leaves normal text alone", () => {
  for (const s of ["Fix token: refresh flow", "Password reset page banao", "https://github.com/x/demo/pull/5", "`feat/1-token-refresh`"]) assert.equal(redact(s), s);
});
test("redact stays fast on long hyphenated text", () => {
  const began = Date.now();
  for (const s of ["token-".repeat(3400), "a-".repeat(10_000), "x".repeat(20_000)]) redact(s);
  assert.ok(Date.now() - began < 3000, `${Date.now() - began} ms`);
});
test("redact covers nested payloads", () => assert.deepEqual(redact({ a: [{ b: "TOKEN=abcdef" }], n: 1 }), { a: [{ b: "TOKEN=[REDACTED]" }], n: 1 }));

test("slug always has text", () => {
  assert.equal(slugify("Fix SafePay: retry!"), "fix-safepay-retry");
  assert.equal(slugify("لاگ ان"), "task");
});
test("issue text written by people survives repeated merges", () => {
  const info = { description: "d", checklist: ["one"], branch: "feat/1-x", agent: "Codex" };
  const twice = mergeIssueBody(mergeIssueBody("Client text\n- [x] old", info), info);
  assert.ok(twice.startsWith("Client text\n- [x] old"));
  assert.equal(twice.split("task-bot:start").length, 2);
});
test("ticking: exact first, no blanks, no guesses", () => {
  const body = "- [ ] add tests\n- [ ] add tests for login\n- [ ] docs page";
  const r = tickItems(body, ["add tests", "", "docs"]);
  assert.equal(r.body, "- [x] add tests\n- [ ] add tests for login\n- [x] docs page");
  assert.deepEqual(tickItems(body, ["add"]).unmatched, ["add"]);
});
test("runShell reports exit code and kills a hung command", async () => {
  assert.equal((await runShell("exit 3", ".")).code, 3);
  const hung = await runShell(`"${process.execPath}" -e "setTimeout(()=>{},60000)"`, ".", 700);
  assert.ok(hung.timedOut && !hung.ok && hung.ms < 15000);
});
