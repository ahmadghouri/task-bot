// Runs an external "create" once per key. After a crash the outcome is unknown, so `find` looks before `create` runs again.
import { isDuplicateKey } from "../db/connection.js";
import { withLease } from "../db/lease.js";
import { Operation } from "../models/index.js";
import { redact } from "../redact.js";

export async function runOnce({ key, type, task, find, create }) {
  const upsert = () => Operation.findOneAndUpdate(
    { key }, { $setOnInsert: { key, type, task: task._id, project: task.project } }, { upsert: true, returnDocument: "after" }
  ).lean();
  const op = await upsert().catch((e) => (isDuplicateKey(e) ? upsert() : Promise.reject(e)));

  return withLease(Operation, op._id, "run", { wait: 30_000 }, async () => {
    const now = await Operation.findById(op._id).lean();
    if (now.status === "succeeded") return now.result;
    await Operation.updateOne({ _id: op._id }, { $inc: { attempts: 1 } });
    try {
      const result = (await find()) || (await create());
      await Operation.updateOne({ _id: op._id }, { $set: { status: "succeeded", result }, $unset: { last_error: 1 } });
      return result;
    } catch (e) {
      await Operation.updateOne({ _id: op._id }, { $set: { status: "failed", last_error: redact(e.message).slice(0, 1000) } }).catch(() => {});
      throw e;
    }
  });
}
