// npm run migrate -- "<project folder>" [--apply]     Without --apply nothing is imported.
import { closeDb } from "../src/db/connection.js";
import { redact } from "../src/redact.js";
import { migrate } from "../src/services/migrate.js";

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("--"));
const unknown = args.filter((a) => a.startsWith("--") && !["--apply", "--dry-run"].includes(a));
try {
  if (!dir || unknown.length) throw new Error('Istemal: npm run migrate -- "<project folder>" [--apply]');
  const r = await migrate(dir, { apply: args.includes("--apply") && !args.includes("--dry-run") });
  if (!r.found) console.log(`Purani file nahi hai: ${r.file}\nKuch import karne ko nahi.`);
  else {
    console.log(r.applied ? "✅ Import mukammal" : "DRY RUN: koi task import nahi hua");
    for (const [title, rows] of [["Import", r.imported], ["Pehle se import", r.already], ["Chhora gaya", r.skipped]]) if (rows.length) console.log(`\n${title}:\n  ${rows.join("\n  ")}`);
    console.log(r.applied ? `\nBackup: ${r.backup}\nAsal file bhi wahin hai: ${r.file}` : "\nSahi lage to --apply ke saath chalayein.");
  }
} catch (e) {
  console.error("❌ " + redact(e.message));
  process.exitCode = 1;
} finally {
  await closeDb();
}
