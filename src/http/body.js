export class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

export function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const tooLarge = () => reject(new HttpError(413, "too_large"));
    if (Number(req.headers["content-length"]) > max) return tooLarge();
    const parts = [];
    let size = 0;
    const add = (part) => {
      size += part.length;
      if (size <= max) return parts.push(part);
      req.off("data", add);
      parts.length = 0;
      tooLarge();
    };
    req.on("data", add).on("end", () => resolve(Buffer.concat(parts))).on("error", reject).on("close", () => reject(new HttpError(400, "incomplete")));
  });
}
