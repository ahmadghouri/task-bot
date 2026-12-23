// Reads the values of a request. Checking what they mean is the job of each data function's zod schema.
import { HttpError } from "./errors.js";

const MAX_BODY = 64 * 1024;
const bad = (name, why) => new HttpError(400, "INVALID_PARAMS", `'${name.slice(0, 50)}' ${why}`);

function convert(route, name, text) {
  if (route.numbers.includes(name)) {
    if (!/^-?\d{1,15}(\.\d{1,10})?$/.test(text)) throw bad(name, "number hona chahiye.");
    return Number(text);
  }
  if (route.booleans.includes(name)) {
    if (text !== "true" && text !== "false") throw bad(name, "true ya false hona chahiye.");
    return text === "true";
  }
  return text;
}

export function readQuery(route, search) {
  const values = {};
  const names = new Set(search.keys());
  for (const name of names) {
    const texts = search.getAll(name);
    const isList = route.lists.includes(name);
    if (texts.length > 1 && !isList) throw bad(name, "ek hi dafa likhein.");
    const converted = texts.map((t) => convert(route, name, t));
    // defineProperty: a name like __proto__ must arrive as a plain unknown name
    Object.defineProperty(values, name, { value: isList ? converted : converted[0], enumerable: true, configurable: true, writable: true });
  }
  return values;
}

export async function readJsonBody(req) {
  if (!/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? "")) throw new HttpError(415, "BODY_INVALID", "Sirf JSON qabool hai.");
  const chunks = [];
  let size = 0;
  // Leaving the loop early must not close the connection: the refusal still has to be sent.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "BODY_TOO_LARGE", "Request bohat bari hai.", { Connection: "close" });
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    // reported below
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "BODY_INVALID", "Request ka JSON sahi nahi.");
  return body;
}
