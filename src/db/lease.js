// Exclusive work on one document. A lease expires by itself, so a crashed agent never blocks others for long.
import { randomUUID } from "node:crypto";
import { BotError } from "../errors.js";
import { sleep } from "../util.js";

const QUIET = { timestamps: false }; // a lease is no change to the document

export async function withLease(Model, id, name, { ttl = 30_000, wait = 0 } = {}, fn) {
  const field = `leases.${name}`;
  const owner = randomUUID();
  const deadline = Date.now() + wait;
  const until = () => new Date(Date.now() + ttl);

  for (;;) {
    const got = await Model.updateOne(
      { _id: id, $or: [{ [field]: { $exists: false } }, { [`${field}.until`]: { $lte: new Date() } }] },
      { $set: { [field]: { owner, until: until() } } }, QUIET
    );
    if (got.modifiedCount) break;
    if (Date.now() >= deadline) throw new BotError("LOCKED", `Doosra agent abhi yehi kaam kar raha hai (${name}). Thori dair baad dobara try karo.`);
    await sleep(100);
  }

  const beat = setInterval(() => {
    Model.updateOne({ _id: id, [`${field}.owner`]: owner }, { $set: { [`${field}.until`]: until() } }, QUIET).catch(() => {});
  }, ttl / 3);
  try {
    return await fn();
  } finally {
    clearInterval(beat);
    // if this fails the lease simply expires
    await Model.updateOne({ _id: id, [`${field}.owner`]: owner }, { $unset: { [field]: 1 } }, QUIET).catch(() => {});
  }
}
