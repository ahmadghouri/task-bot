// What an agent process is given: a short list of environment variables, and a folder that is checked first.
import fs from "node:fs";
import path from "node:path";
import { BotError } from "../errors.js";
import { isInside, samePath } from "../git/worktrees.js";

const KEEP =
  process.platform === "win32"
    ? ["SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "OS", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS", "TEMP", "TMP",
       "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432",
       "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_GIT_BASH_PATH"]
    : ["HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "TMPDIR", "XDG_CONFIG_HOME", "CLAUDE_CONFIG_DIR"];

const FIXED = {
  NoDefaultCurrentDirectoryInExePath: "1", // Windows: do not run a git.exe that lies in the worktree
  GIT_TERMINAL_PROMPT: "0",
  DISABLE_AUTOUPDATER: "1", // the approved program must stay the same
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
  ENABLE_CLAUDEAI_MCP_SERVERS: "false",
};

// A list of names to keep, not to remove: a new secret in the owner's environment stays out by itself.
export function agentEnvironment(from = process.env) {
  const names = new Map(Object.keys(from).map((k) => [process.platform === "win32" ? k.toLowerCase() : k, k]));
  const get = (name) => from[names.get(process.platform === "win32" ? name.toLowerCase() : name)];
  const env = {};
  for (const name of KEEP) if (get(name) !== undefined) env[name] = get(name);
  // a relative entry would point into the worktree
  env.PATH = (get("PATH") || "").split(path.delimiter).filter((p) => path.isAbsolute(p.replace(/^"|"$/g, ""))).join(path.delimiter);
  return { ...env, ...FIXED };
}

const refuse = (why) => new BotError("RUNNER_WORKTREE_INVALID", `Agent is folder mein nahi chal sakta: ${why}`);

const pointer = (file, what) => {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    throw refuse(what);
  }
};

// Reads git's own worktree registration without running git. Returns real paths: { dir, mainRoot }.
export function linkedWorktree(cwd) {
  if (!path.isAbsolute(cwd || "")) throw refuse(`poora path chahiye, mila: ${cwd}`);
  let dir;
  try {
    dir = fs.realpathSync.native(cwd);
  } catch {
    throw refuse(`${cwd} nahi mila`);
  }
  const link = path.join(dir, ".git");
  if (!fs.lstatSync(link, { throwIfNoEntry: false })?.isFile()) throw refuse(`${dir} task ka alag worktree nahi (main folder ya git worktree nahi)`);
  const gitDir = pointer(link, `${link} parhi nahi ja saki`).match(/^gitdir: (.+)$/)?.[1];
  // <main>/.git/worktrees/<name>, and git's own copy must point back here
  const registered = gitDir && path.resolve(dir, gitDir);
  const common = registered && path.dirname(path.dirname(registered));
  if (!registered || path.basename(path.dirname(registered)) !== "worktrees" || path.basename(common) !== ".git") throw refuse(`${link} kisi worktree ki file nahi`);
  const back = pointer(path.join(registered, "gitdir"), `${dir} git mein registered nahi`);
  if (!samePath(path.resolve(registered, back), link)) throw refuse(`${dir} git mein registered nahi`);
  const mainRoot = fs.realpathSync.native(path.dirname(common));
  if (isInside(dir, mainRoot) || isInside(mainRoot, dir)) throw refuse(`${dir} main folder ke andar ya upar hai`);
  return { dir, mainRoot };
}

// The worktree must also belong to a project the owner listed.
export function allowedWorktree(config, cwd) {
  const found = linkedWorktree(cwd);
  const project = (config.projects || []).find((p) => samePath(p.path, found.mainRoot));
  if (!project) throw refuse(`${found.mainRoot} runner ki projects list mein nahi`);
  return { ...found, project: project.key };
}
