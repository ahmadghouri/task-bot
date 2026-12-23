// npm run dashboard:seed     Fills an empty demo database, named in MONGO_URI, with rows for every page.
import { randomBytes } from "node:crypto";
import { closeDb, connectDb } from "../src/db/connection.js";
import { createAccount, ROLES } from "../src/dashboard/server/accounts.js";
import { User } from "../src/models/index.js";
import { redact } from "../src/redact.js";
import { seed } from "./seed/data.js";
import { readTarget, requireEmpty } from "./seed/target.js";

try {
  await requireEmpty(readTarget());
  await connectDb();
  const [shop] = await seed();
  const word = randomBytes(12).toString("base64url"); // new on every run
  for (const role of ROLES) await createAccount({ email: `${role}@example.com`, role, password: word });
  await User.updateMany({ role: { $ne: "owner" } }, { $set: { projects: [shop._id] } });
  console.log(`✅ Demo data tayyar.\nLogin: ${ROLES.map((r) => `${r}@example.com`).join(", ")}\nIn sab ka password (sirf abhi dikhega): ${word}`);
} catch (e) {
  console.error("❌ " + redact(e.message));
  process.exitCode = 1;
} finally {
  await closeDb();
}
