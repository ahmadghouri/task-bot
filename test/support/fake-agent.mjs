// Stands in for the real agent. Usage: fake-agent.mjs <mode> [value]
import { spawn } from "node:child_process";
import fs from "node:fs";

const [mode, value] = process.argv.slice(2);
if (process.argv.includes("--version")) {
  console.log(`${process.env.CLAUDE_CONFIG_DIR?.match(/version-([\d.]+)$/)?.[1] || "2.1.400"} (Claude Code)`);
  process.exit();
}
let prompt = "";
for await (const d of process.stdin) prompt += d;

const result = (result, more) => JSON.stringify({ type: "result", subtype: "success", is_error: false, num_turns: 3, total_cost_usd: 0.25, result, ...more }) + "\n";
const forever = "setInterval(() => {}, 1000)";
const write = (text) => new Promise((r) => process.stdout.write(text, r));

if (mode === "report") {
  fs.writeFileSync(value, JSON.stringify({ prompt, env: process.env, args: process.argv.slice(4), cwd: process.cwd() }));
  await write(result("done"));
} else if (mode === "result") {
  await write(value + "\n");
} else if (mode === "split") {
  // the secret arrives in two pieces
  const text = result(value);
  const middle = text.indexOf(value) + Math.floor(value.length / 2);
  await write(text.slice(0, middle));
  await new Promise((r) => setTimeout(r, 200));
  await write(text.slice(middle));
} else if (mode === "huge") {
  const block = "x".repeat(1024 * 1024) + "\n";
  for (let i = 0; i < 25; i++) await write(block);
  await write(result("after a lot of output " + "y".repeat(5000)));
} else if (mode === "fail") {
  console.error(value);
  process.exitCode = 7;
} else if (mode === "tree" || mode === "orphan") {
  // child -> grandchild; "orphan" exits and leaves its child running
  const inner = `const c = require("child_process").spawn(process.execPath, ["-e", ${JSON.stringify(forever)}], { stdio: "ignore" }); require("fs").writeFileSync(${JSON.stringify(value)}, JSON.stringify([process.pid, c.pid])); ${forever}`;
  spawn(process.execPath, ["-e", inner], { stdio: "inherit", detached: mode === "orphan" && process.platform === "win32" });
  while (!fs.existsSync(value) || !fs.readFileSync(value, "utf8").endsWith("]")) await new Promise((r) => setTimeout(r, 50));
  if (mode === "tree") setInterval(() => {}, 1000);
  else {
    await write(result("left a child"));
    process.exit();
  }
}
