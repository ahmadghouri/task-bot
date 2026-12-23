import mongoose from "mongoose";
import { setting } from "../env.js";
import { BotError } from "../errors.js";
import { models } from "../models/index.js";
import { redact } from "../redact.js";

const LOCAL = "mongodb://127.0.0.1:27017/taskbot";
const log = (m) => console.error(`[task-bot] ${redact(m)}`); // stdout belongs to MCP

const { connection } = mongoose;
connection.on("disconnected", () => log("MongoDB disconnected"));
connection.on("reconnected", () => log("MongoDB reconnected"));
connection.on("error", (e) => log(`MongoDB error: ${e.message}`));

let opening;

// Opens once per process; a failed attempt can be retried by the next call.
export function connectDb() {
  return (opening ||= open().catch((e) => {
    opening = undefined;
    throw e;
  }));
}

async function open() {
  const uri = setting("MONGO_URI") || LOCAL;
  const hasName = /^mongodb(\+srv)?:\/\/[^/]+\/[^?]/.test(uri);
  try {
    await mongoose.connect(uri, {
      ...(hasName ? {} : { dbName: "taskbot" }),
      serverSelectionTimeoutMS: 5000,
      autoIndex: false,
      autoCreate: false,
    });
    const hello = await connection.db.admin().command({ hello: 1 });
    if (!hello.setName && hello.msg !== "isdbgrid")
      throw new BotError("REPLICA_SET_REQUIRED", "MongoDB replica set nahi hai, is liye transactions nahi chalengi. Local MongoDB ko replica set banayein ya Atlas use karein.");
    for (const m of models) await m.createIndexes();
  } catch (e) {
    await mongoose.disconnect().catch(() => {});
    throw e instanceof BotError ? e : dbError(e);
  }
}

export const dbError = (e) => new BotError("DB_UNAVAILABLE", `MongoDB se kaam nahi ho saka. MONGO_URI aur MongoDB service check karein.\n${redact(e.message)}`);
export const isConnectionError = (e) => /ServerSelection|MongoNetwork|MongoNotConnected|MongoTopologyClosed/.test(e?.name || "");
export const isDuplicateKey = (e) => e?.code === 11000;

export const inTransaction = (fn) => connection.withSession((session) => session.withTransaction(() => fn(session)));

export async function closeDb() {
  await opening?.catch(() => {});
  opening = undefined;
  await mongoose.disconnect();
}
