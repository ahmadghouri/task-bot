// The only file that names the modules the runner is built from. Everything else gets them as `deps`,
// so tests can pass stubs and nothing can start a real agent by accident.
import { BotError } from "../errors.js";

const PARTS = {
  "./config.js": ["loadRunnerConfig"],
  "./claude.js": ["buildCommand"],
  "./process.js": ["runAgent", "processMatches", "killTree"],
  "../services/claims.js": ["claimLimit", "claimTask", "renewClaims", "releaseTask"],
};

export async function loadDeps() {
  const deps = {};
  for (const [file, names] of Object.entries(PARTS)) {
    let found = {};
    try {
      found = await import(file);
    } catch (e) {
      if (e.code !== "ERR_MODULE_NOT_FOUND") throw e;
    }
    for (const name of names) {
      if (typeof found[name] !== "function") throw new BotError("RUNNER_OFF", `Runner is install mein mukammal nahi (${name} nahi mila), is liye band hai.`);
      deps[name] = found[name];
    }
  }
  return deps;
}
