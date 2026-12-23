// PreToolUse hook: main/master branch ki hifazat
// 1) File edits (Edit/Write/...) main par block
// 2) Shell commands (Bash/PowerShell): main par git commit/push/merge, sed -i,
//    redirects, rm/mv waghaira block — aur kisi bhi branch se main par explicit push block
import { execFileSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";

function getBranch(dir) {
  try {
    return execFileSync("git", ["-C", dir, "rev-parse", "--abbrev-ref", "HEAD"], {
      windowsHide: true, stdio: ["ignore", "pipe", "ignore"],
    }).toString().trim();
  } catch {
    return null; // git repo nahi
  }
}

function block(msg) {
  console.error("BLOCKED: " + msg);
  process.exit(2); // 2 = block, message Claude ko wapas jata hai
}

let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  try {
    const j = JSON.parse(input);
    const tool = j.tool_name || "";

    // ---- Shell commands ----
    if (tool === "Bash" || tool === "PowerShell") {
      const cmd = j.tool_input?.command || "";
      const dir = j.cwd;
      if (!dir || !fs.existsSync(dir)) process.exit(0);
      const branch = getBranch(dir);
      if (!branch) process.exit(0);

      // Kisi bhi branch se main/master par explicit push
      if (/\bgit\b[^\n]*\bpush\b[^\n]*\b(origin|upstream)\b[^\n]*\b(main|master)\b/.test(cmd))
        block("Remote main/master par direct push mana hai. finish_task se PR banao.");

      if (branch === "main" || branch === "master") {
        if (/\bgit\s+(commit|push|merge|rebase|cherry-pick|am)\b/.test(cmd))
          block(`'${branch}' par git ${RegExp.$1 || "write"} mana hai. Pehle start_task chalao — wo feature branch bana dega.`);
        if (/\bsed\s+(-\w*\s+)*-i\b/.test(cmd) || /\btee\s+(?!\/dev\/)/.test(cmd) ||
            /(^|[^0-9&>])>(?!\s*(\/dev\/null|&))/.test(cmd) ||
            /\b(rm|mv|cp|del|ri|move|copy)\s/.test(cmd))
          block(`'${branch}' par shell se file changes mana hain. Pehle start_task chalao.`);
      }
      process.exit(0);
    }

    // ---- File edits ----
    const file = j.tool_input?.file_path || j.tool_input?.notebook_path;
    const dir = file ? path.dirname(path.resolve(file)) : j.cwd;
    if (!dir || !fs.existsSync(dir)) process.exit(0);
    const branch = getBranch(dir);
    if (!branch) process.exit(0);

    if (branch === "main" || branch === "master") {
      block(
        `'${branch}' branch par direct edit mana hai. ` +
        `Pehle task-bot ka start_task tool chalao — wo issue banayega aur feature branch par checkout karega.`
      );
    }
    process.exit(0);
  } catch {
    process.exit(0);
  }
});
