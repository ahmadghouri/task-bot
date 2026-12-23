// Optional local runner (npm run runner). Off by default, see docs/RUNNER.md.
// npm run runner -- --stop   stops every run, whether or not a runner is alive.
import { closeDb, connectDb } from "./src/db/connection.js";
import { redact } from "./src/redact.js";
import { createRunner } from "./src/runner/loop.js";
import { loadDeps } from "./src/runner/wiring.js";
import { liveRuns } from "./src/services/runs.js";
import { stopRuns } from "./src/tools/runs.js";

const args = process.argv.slice(2);
try {
  if (args.length > 1 || (args[0] && args[0] !== "--stop")) throw new Error("Istemal: npm run runner [-- --stop]");
  if (args[0]) {
    await connectDb();
    const runs = await liveRuns({});
    console.log(runs.length ? await stopRuns(runs, "owner:terminal", await loadDeps().catch(() => null)) : "Koi run nahi chal raha.");
  } else {
    const deps = await loadDeps();
    await connectDb();
    const runner = createRunner(deps);
    let closing;
    for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"]) process.on(signal, () => {
      closing ||= runner.stop();
      console.log("Runner band ho raha hai, chalta hua agent roka ja raha hai...");
    });
    const done = runner.start();
    console.log("Runner: manzoor shuda runs ka intezar. Band karne ke liye Ctrl+C.");
    await done;
    await closing;
  }
} catch (e) {
  console.error(`❌ ${redact(e.message)}`);
  process.exitCode = 1;
} finally {
  await closeDb();
}
