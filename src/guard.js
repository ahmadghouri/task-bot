// Decides whether an agent's tool call may run. Returns a reason to block, or null.
// It reads commands, it is not a sandbox: a script can still write files or push. The pre-push hook and
// GitHub branch protection are the layers behind it.
import path from "node:path";
import { BOT_DIR } from "./env.js";
import { CONFIG_FILE } from "./repo.js";
import { parse } from "./shell.js";

const START_FIRST = "Pehle task-bot ka start_task chalao, wo feature branch bana dega.";
const NO_TASK = (branch) =>
  `Branch '${branch}' ka koi chalta task nahi, is liye yahan file change mana hai. Pehle start_task chalao (purana kaam ho to resume_task). ` +
  "Agar task-bot ke tools is session mein nahi hain to kaam yahin rok do aur user se kaho: VS Code window reload kar ke nayi chat khole.";
const LOCAL_WRITES = new Set(["commit", "merge", "rebase", "cherry-pick", "revert", "am", "apply", "rm", "mv"]);
const WRAPPERS = new Set(["sudo", "env", "command", "exec", "time", "nohup", "xargs", "then", "do", "else", "if", "while", "!"]);
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "cmd", "powershell", "pwsh"]);
const INTERPRETERS = /^(node|deno|bun|python[\d.]*|py|ruby|perl|php)$/;
const CODE_WRITES =
  /writeFile|appendFile|createWriteStream|copyFile|cpSync|unlink|\brm(Sync|dir|tree)?\s*\(|rename(Sync)?\s*\(|write_(text|bytes)|os\.remove|shutil\.|open\s*\([^)]*,\s*(mode\s*=\s*)?["'][wax]|File\.write|file_put_contents/;

// The local runner is the owner's: agents may not change its settings, approve a run or start it.
const RUNNER_CONFIG = "runner.config.json";
const RUNNER_ONLY = "Runner ki setting, approval aur start sirf user khud terminal se karta hai.";
const STARTERS = new Set(["start", "start-process", "saps", "winpty", "npx", "npm", "pnpm", "yarn", "bun"]);
const samePlace = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
const inBot = (dir) => samePlace(dir.slice(0, BOT_DIR.length), BOT_DIR) && /^([\\/]|$)/.test(dir.slice(BOT_DIR.length));

function startsRunner(name, args, dir) {
  const words = args.flatMap((a) => [a, ...a.split(/[\s,'"]+/)]).filter(Boolean); // Start-Process gets its arguments as one text
  if (words.some((a) => /(^|[\\/])approve-run(\.[cm]?js)?$/i.test(a))) return true;
  const paths = words.map((a) => resolvePath(a, dir));
  if (paths.some((p) => samePlace(p.replace(/\.js$/i, ""), path.join(BOT_DIR, "runner")))) return true;
  return STARTERS.has(name) && [dir, ...paths].some(inBot) && args.some((a) => /^runner$/i.test(a)); // npm run runner
}

// Which arguments are written to. "last" = only the destination.
const BASH_WRITERS = { rm: "all", rmdir: "all", mv: "all", cp: "last", tee: "all", touch: "all", truncate: "all", ln: "last", install: "last" };
const PS_WRITERS = {
  "set-content": "first", sc: "first", "add-content": "first", ac: "first", "clear-content": "first", clc: "first",
  "out-file": "first", "tee-object": "first", "new-item": "first", ni: "first", "remove-item": "first", ri: "first", rm: "first",
  del: "first", erase: "first", rd: "first", rmdir: "first", "rename-item": "first", ren: "first", rni: "first",
  "move-item": "all", mi: "all", move: "all", mv: "all", "copy-item": "last", copy: "last", cp: "last", cpi: "last",
};

const baseName = (w) => w.replace(/\\/g, "/").split("/").pop().replace(/\.(exe|cmd|bat)$/i, "").toLowerCase();

function resolvePath(p, cwd) {
  let s = p.replace(/\$env:(\w+)|\$\{(\w+)\}|\$(\w+)/gi, (all, a, b, c) => process.env[a || b || c] ?? all);
  if (/^~(?=[/\\]|$)/.test(s)) s = (process.env.USERPROFILE || process.env.HOME || "~") + s.slice(1);
  if (process.platform === "win32") s = s.replace(/^\/([a-zA-Z])(?=\/|$)/, "$1:/");
  return path.resolve(cwd, s);
}

const isSink = (p) => /^(\/dev\/|nul$|\$null$|&)/i.test(p);

// inspect(path) -> { branch, protectedBranches: Set, noTask } of the repo holding that path, or null
// noTask: the project wants a task for every change and this branch has none.
export function check({ tool, input, cwd }, inspect) {
  const whyNot = (p, what) => {
    const repo = inspect(p);
    if (repo?.protectedBranches.has(repo.branch)) return `'${repo.branch}' ${what} mana hai. ${START_FIRST}`;
    return repo?.noTask ? NO_TASK(repo.branch) : null;
  };
  const checkFile = (file) => {
    if (path.basename(file) === CONFIG_FILE)
      return `${CONFIG_FILE} quality gate ki setting hai, isay sirf user khud badal sakta hai.`;
    if (path.basename(file).toLowerCase() === RUNNER_CONFIG) return RUNNER_ONLY;
    return whyNot(file, "branch par direct file change");
  };

  if (tool !== "Bash" && tool !== "PowerShell") {
    const file = input?.file_path || input?.notebook_path;
    return file ? checkFile(path.resolve(cwd, file)) : null;
  }
  return checkScript(input?.command || "", tool === "PowerShell", cwd, 0);

  function checkScript(src, powershell, dir, depth) {
    if (depth > 5) return "Command bohat zyada nested hai, isay seedha likho.";
    const { commands, bodies } = parse(src, powershell);
    for (const { words, writes } of commands) {
      for (const w of writes) {
        const why = !isSink(w) && checkFile(resolvePath(w, dir));
        if (why) return why;
      }
      let i = 0;
      while (i < words.length && (WRAPPERS.has(words[i]) || /^\w+=/.test(words[i]) || (i && WRAPPERS.has(words[i - 1]) && words[i].startsWith("-")))) i++;
      if (i >= words.length) continue;
      const name = baseName(words[i]);
      const args = words.slice(i + 1);

      if (["cd", "pushd", "set-location", "sl", "chdir"].includes(name)) {
        const to = args.find((a) => !a.startsWith("-") && a.toLowerCase() !== "/d");
        if (to) dir = resolvePath(to, dir);
        continue;
      }
      const why = checkCommand(name, args, dir, powershell, bodies, depth);
      if (why) return why;
    }
    return null;
  }

  function checkCommand(name, args, dir, powershell, bodies, depth) {
    if (/^approve-run(\.[cm]?js)?$/.test(name)) return RUNNER_ONLY;
    if ((STARTERS.has(name) || INTERPRETERS.test(name)) && startsRunner(name, args, dir)) return RUNNER_ONLY;
    if (name === "git") return checkGit(args, dir);
    if (name === "gh") return checkGh(args);
    if (name === "eval" || name === "iex" || name === "invoke-expression") return checkScript(args.join(" "), powershell, dir, depth + 1);
    if (SHELLS.has(name)) {
      const at = args.findIndex((a) => /^(-\w*c|-command|\/c)$/i.test(a));
      if (at < 0) return null;
      const rest = args.slice(at + 1);
      const ps = name === "powershell" || name === "pwsh";
      return checkScript(ps || name === "cmd" ? rest.join(" ") : rest[0] || "", ps, dir, depth + 1);
    }
    if (INTERPRETERS.test(name)) {
      const code = [...args, ...bodies].join("\n");
      if (code.toLowerCase().includes(RUNNER_CONFIG) && CODE_WRITES.test(code)) return RUNNER_ONLY;
      const inPlace = name === "perl" && args.some((a) => /^-\w*i/.test(a));
      return inPlace || CODE_WRITES.test(code) ? whyNot(dir, "par script se file change") : null;
    }
    if (name === "sed" && args.some((a) => /^(-[a-zA-Z]*i|--in-place)/.test(a))) {
      const file = args.filter((a) => !a.startsWith("-")).pop();
      return file ? checkFile(resolvePath(file, dir)) : null;
    }
    if (name === "dd") {
      const of = args.find((a) => a.startsWith("of="));
      return of && !isSink(of.slice(3)) ? checkFile(resolvePath(of.slice(3), dir)) : null;
    }
    const mode = (powershell ? PS_WRITERS : BASH_WRITERS)[name];
    if (!mode) return null;
    for (const t of writeTargets(args, mode, powershell)) {
      const why = !isSink(t) && checkFile(resolvePath(t, dir));
      if (why) return why;
    }
    return null;
  }

  function checkGit(args, dir) {
    let i = 0;
    for (; i < args.length && args[i].startsWith("-"); i++) {
      const a = args[i];
      if (a === "-C") dir = resolvePath(args[++i] || ".", dir);
      else if (a === "-c") {
        if (/^core\.hookspath/i.test(args[++i] || "")) return "Git hooks ko bypass karna mana hai.";
      } else if (a === "--git-dir" || a === "--work-tree") dir = resolvePath(args[++i] || ".", dir);
    }
    const sub = args[i];
    const rest = args.slice(i + 1);
    if (sub === "push") return checkPush(rest, dir);
    if (sub === "branch" && rest.some((a) => /^-\w*D/.test(a) || a === "--force"))
      return "Branch zabardasti delete karna sirf user ka faisla hai.";
    return LOCAL_WRITES.has(sub) ? whyNot(dir, `par git ${sub}`) : null;
  }

  function checkPush(args, dir) {
    const repo = inspect(dir);
    const isProtected = (b) => (repo ? repo.protectedBranches.has(b) : ["main", "master"].includes(b));
    const refs = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (/^--(force|mirror|delete|prune|all|branches|no-verify)/.test(a) || /^-[a-zA-Z]*[fd]/.test(a))
        return `git push ${a} mana hai: ye remote history/branches badal sakta hai ya hooks bypass karta hai. User khud kare.`;
      if (a === "-o" || a === "--push-option" || a === "--repo") i++;
      else if (!a.startsWith("-")) refs.push(a);
    }
    const specs = refs.slice(1);
    if (!specs.length) specs.push("HEAD");
    for (const s of specs) {
      if (s.startsWith("+") || s.startsWith(":")) return "Force-push ya remote branch delete mana hai. User khud kare.";
      const dst = s.split(":").pop().replace(/^refs\/heads\//, "");
      const target = dst === "HEAD" || dst === "@" ? repo?.branch : dst;
      if (isProtected(target)) return `'${target}' par direct push mana hai. finish_task se PR banao.`;
    }
    return null;
  }

  function checkGh(args) {
    const pr = args.indexOf("pr");
    if (pr >= 0 && args.slice(pr + 1).find((a) => !a.startsWith("-")) === "merge") return "PR merge sirf user karega.";
    if (args[0] === "api" && args.some((a) => /\/merges?$|mergePullRequest|enablePullRequestAutoMerge/i.test(a))) return "PR merge sirf user karega.";
    if (args[0] === "repo" && args[1] === "delete") return "Repo delete sirf user karega.";
    return null;
  }
}

function writeTargets(args, mode, powershell) {
  if (!powershell) {
    const dirFlag = args.findIndex((a) => a === "-t" || a === "--target-directory");
    if (dirFlag >= 0) return args.slice(dirFlag + 1, dirFlag + 2);
    const files = args.filter((a) => !a.startsWith("-"));
    return mode === "last" ? files.slice(-1) : files;
  }
  const named = [];
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith("-")) positional.push(args[i]);
    else if (/^-(path|filepath|literalpath|destination)$/i.test(args[i])) named.push([args[i].toLowerCase(), args[++i] || "."]);
    else if (/^-(value|encoding|itemtype|name|newname|inputobject|filter|include|exclude|erroraction|width|type)$/i.test(args[i])) i++;
  }
  const destination = named.filter(([k]) => k === "-destination").map(([, v]) => v);
  const paths = named.filter(([k]) => k !== "-destination").map(([, v]) => v);
  let out;
  if (mode === "last") out = destination.length ? destination : positional.slice(-1);
  else if (mode === "all") out = [...paths, ...destination, ...positional];
  else out = paths.length ? paths : positional.slice(0, 1);
  return (out.length ? out : ["."]).flatMap((p) => p.split(",")).filter(Boolean);
}
