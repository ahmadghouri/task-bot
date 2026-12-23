import { createHmac, timingSafeEqual } from "node:crypto";

export const looksSigned = (header) => /^sha256=[0-9a-f]{64}$/i.test(header || "");

export function isValid(secret, rawBody, header) {
  if (!secret || !looksSigned(header)) return false;
  return timingSafeEqual(createHmac("sha256", secret).update(rawBody).digest(), Buffer.from(header.slice(7), "hex"));
}
