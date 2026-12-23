// npm run dashboard:user -- <email> [--role owner|member|viewer]     New user, or a new password for an existing one.
import { parseArgs } from "node:util";
import { closeDb, connectDb } from "../src/db/connection.js";
import { createAccount, findAccount, readEmail, resetPassword, ROLES } from "../src/dashboard/server/accounts.js";
import { readPassword } from "../src/dashboard/server/prompt.js";
import { redact } from "../src/redact.js";

const USAGE = "Istemal: npm run dashboard:user -- <email> [--role owner|member|viewer]\nPassword yahan na likhein: wo alag se poocha jata hai, ya stdin se aata hai.";

function readArgs() {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { role: { type: "string" } } });
    if (positionals.length === 1 && (!values.role || ROLES.includes(values.role))) return { email: readEmail(positionals[0]), role: values.role };
  } catch {
    // An unknown argument could be a password, so it is not repeated.
  }
  throw new Error(USAGE);
}

try {
  const { email, role } = readArgs();
  await connectDb();
  const user = await findAccount(email);
  if (!user && !role) throw new Error(`Yeh user nahi hai. Naya banane ke liye --role likhein.\n${USAGE}`);
  if (user && role) throw new Error("Yeh user pehle se hai. Role dashboard ke Users page se badlein; sirf password badalna ho to --role na likhein.");
  const password = await readPassword();
  if (user) {
    const { revoked } = await resetPassword({ email, password });
    console.log(`✅ Password badal gaya. ${revoked} purane login khatam.${user.disabled ? " Yeh user band hai, is liye login phir bhi nahi hoga." : ""}`);
  } else {
    await createAccount({ email, role, password });
    console.log(`✅ User ban gaya (${role}).${role === "owner" ? "" : " Is ke projects owner Users page se chunay."}`);
  }
} catch (e) {
  console.error("❌ " + redact(e.message));
  process.exitCode = 1;
} finally {
  await closeDb();
}
