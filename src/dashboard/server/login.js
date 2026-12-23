// Checks email and password. Every refusal looks the same, whatever the reason.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { User } from "../../models/index.js";
import { HttpError } from "./errors.js";
import { createLimiter } from "./limiter.js";
import { checkPassword, MAX_LENGTH } from "./password.js";
import { createSession, endSession } from "./sessions.js";

export const DEVICE_MS = 90 * 24 * 60 * 60_000;
const WINDOW_MS = 5 * 60_000;
const MAX_CHECKS = 4; // password checks at the same time; each takes memory and CPU

const loginParams = z.strictObject({ email: z.string().trim().toLowerCase().min(3).max(254), password: z.string().min(1).max(MAX_LENGTH) });

// A browser that signed in before gets its own counter. Somebody else's wrong passwords then cannot block it.
// The mark is signed with the user's password hash, so it needs no storage and ends with a new password.
const sign = (user, id) => createHmac("sha256", user?.password_hash ?? "nobody").update(`device:${user?._id}:${id}`).digest("base64url");
const newDevice = (user) => {
  const id = randomBytes(16).toString("base64url");
  return `${id}.${sign(user, id)}`;
};
function isKnownDevice(user, value) {
  const [, id, given] = /^([\w-]{22})\.([\w-]{43})$/.exec(value ?? "") ?? [];
  return Boolean(id) && timingSafeEqual(Buffer.from(given), Buffer.from(sign(user, id))) && Boolean(user?.password_hash);
}

export function createLogin({ perAccount = 5, perAddress = 20, windowMs = WINDOW_MS } = {}) {
  const accounts = createLimiter({ max: perAccount, windowMs });
  const addresses = createLimiter({ max: perAddress, windowMs });
  let checks = 0;

  const refuse = (wait) => {
    const seconds = Math.max(1, Math.ceil(wait / 1000));
    throw new HttpError(429, "RATE_LIMITED", `Bohat zyada koshishein. ${seconds} second baad dobara karein.`, { "Retry-After": String(seconds) });
  };

  // ctx.actor is set as soon as the account is known, for the audit log.
  return async function login(body, { address, device, oldToken, ctx }) {
    const parsed = loginParams.safeParse(body);
    if (!parsed.success) throw new HttpError(400, "INVALID_PARAMS", "Email aur password dono likhein.");
    const { email, password } = parsed.data;
    const user = await User.findOne({ email }).select("email role disabled +password_hash").lean();
    ctx.actor = user;

    const known = isKnownDevice(user, device);
    const counters = known ? [[accounts, `device:${user._id}:${device}`]] : [[accounts, `email:${email}`], [addresses, address]];
    const wait = Math.max(...counters.map(([limiter, key]) => limiter.wait(key)));
    if (wait) refuse(wait);
    if (checks >= MAX_CHECKS) refuse(1000);
    // Counted before the slow check, so many tries at once cannot slip through.
    for (const [limiter, key] of counters) limiter.add(key);

    checks++;
    const right = await checkPassword(password, user?.password_hash).finally(() => checks--);
    if (!right || user.disabled) throw new HttpError(401, "LOGIN_FAILED", "Email ya password sahi nahi.");

    accounts.clear(counters[0][1]);
    if (!known) addresses.refund(address); // not cleared: one valid account must not reset the count for others
    await endSession(oldToken);
    return { user, token: await createSession(user), device: known ? device : newDevice(user) };
  };
}
