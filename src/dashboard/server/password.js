// Password hashing with scrypt. Stored as scrypt$N$r$p$salt$hash, so the cost can be raised later.
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { BotError } from "../../errors.js";

const derive = promisify(scrypt);
const COST = { N: 2 ** 15, r: 8, p: 3 }; // about 32 MB of memory for each try
const BYTES = 32;
export const MIN_LENGTH = 12;
export const MAX_LENGTH = 256;

const run = (password, salt, { N, r, p }) => derive(password.normalize("NFC"), salt, BYTES, { N, r, p, maxmem: 256 * N * r });

export async function hashPassword(password) {
  if (password.length < MIN_LENGTH || password.length > MAX_LENGTH) throw new BotError("PASSWORD_INVALID", `Password ${MIN_LENGTH} se ${MAX_LENGTH} huroof ka hona chahiye.`);
  const salt = randomBytes(16);
  const hash = await run(password, salt, COST);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64url"), hash.toString("base64url")].join("$");
}

// Without a stored hash the same work is done for nothing, so an unknown user takes as long as a wrong password.
const NOBODY = { cost: COST, salt: randomBytes(16), hash: randomBytes(BYTES) };

function parse(stored) {
  const m = /^scrypt\$(\d{1,7})\$(\d{1,2})\$(\d{1,2})\$([\w-]{22,})\$([\w-]{43})$/.exec(stored ?? "");
  return m && { cost: { N: Number(m[1]), r: Number(m[2]), p: Number(m[3]) }, salt: Buffer.from(m[4], "base64url"), hash: Buffer.from(m[5], "base64url") };
}

export async function checkPassword(password, stored) {
  const known = parse(stored);
  const { cost, salt, hash } = known ?? NOBODY;
  const same = timingSafeEqual(await run(password, salt, cost), hash);
  return Boolean(known) && same;
}
