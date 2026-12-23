// Which database the demo data may go into: named on the command line, meant for tests, and empty.
import mongoose from "mongoose";
import { BotError } from "../../src/errors.js";

const refuse = (why) => new BotError("SEED_REFUSED", `${why} Kuch nahi likha gaya.`);

// Only the real environment counts. The .env file names the database that is in use.
export function readTarget(uri = process.env.MONGO_URI) {
  if (!uri) throw refuse("MONGO_URI terminal mein khud set karein (.env wali nahi li jati).");
  const name = decodeURIComponent(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/.exec(uri)?.[1] ?? "");
  if (!name || name.toLowerCase() === "taskbot") throw refuse("Asal database 'taskbot' mein demo data nahi dala ja sakta.");
  if (!/(^|[_-])(test|demo)([_-]|$)/i.test(name)) throw refuse("Database ke naam mein 'demo' ya 'test' hona chahiye, e.g. taskbot_demo.");
  return uri;
}

// Runs before anything else connects, because connecting normally already creates collections.
export async function requireEmpty(uri) {
  const c = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 5000, autoCreate: false, autoIndex: false }).asPromise();
  try {
    for (const { name } of await c.db.listCollections({}, { nameOnly: true }).toArray())
      if (!name.startsWith("system.") && (await c.db.collection(name).findOne({}, { projection: { _id: 1 } }))) throw refuse(`Is database mein pehle se data hai (${name}).`);
  } finally {
    await c.close();
  }
}
