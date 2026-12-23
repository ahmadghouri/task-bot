// Serves the built page. Only files found in the build folder have an address, so no request can name another file.
import fs from "node:fs/promises";
import path from "node:path";
import { HttpError } from "./errors.js";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon",
  ".woff": "font/woff", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8",
};
const MISSING = "Dashboard ka page abhi build nahi hua. docs/DASHBOARD.md mein 'Build' dekhein, phir page refresh karein.";

// Links and unknown file types are left out. Each folder is read on its own: readdir's recursive mode follows Windows junctions.
async function listFiles(root, folder = "", files = new Map()) {
  const entries = await fs.readdir(path.join(root, folder), { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const url = `${folder}/${entry.name}`;
    const type = TYPES[path.extname(entry.name).toLowerCase()];
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory()) await listFiles(root, url, files);
    else if (entry.isFile() && type) files.set(url, { file: path.join(root, url), type });
  }
  return files;
}

export async function createStatic(root) {
  let files = await listFiles(root);

  async function read(url) {
    const found = files.get(url);
    const body = found && (await fs.readFile(found.file).catch(() => null));
    if (!body) return null;
    const cache = url.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache"; // names in /assets hold a hash
    return { status: 200, body, headers: { "Content-Type": found.type, "Cache-Control": cache } };
  }

  async function serve(req, rawPath) {
    if (req.method !== "GET" && req.method !== "HEAD") throw new HttpError(405, "METHOD_NOT_ALLOWED", "Yeh tareeqa yahan nahi chalta.", { Allow: "GET, HEAD" });
    let url;
    try {
      url = decodeURIComponent(rawPath);
    } catch {
      url = "..";
    }
    if (/[\\\0]|(^|\/)\.\.?(\/|$)/.test(url)) throw new HttpError(400, "PATH_INVALID", "Pata sahi nahi.");
    const asset = url !== "/index.html" && (await read(url));
    if (asset) return asset;
    if (/\.[^/]*$/.test(url) && url !== "/index.html") throw new HttpError(404, "NOT_FOUND", "Yeh file maujood nahi.");
    files = await listFiles(root); // a page load after a new build finds the new files
    const page = await read("/index.html"); // the page itself decides what the address means
    if (!page) throw new HttpError(503, "BUILD_MISSING", MISSING);
    return page;
  }
  return { serve, isBuilt: () => files.has("/index.html"), missing: MISSING };
}
