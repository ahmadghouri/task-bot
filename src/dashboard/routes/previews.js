import { endPreview, livePreviews, previewDetail, startPreview } from "../data/preview.js";

const owner = { role: "owner", numbers: [], booleans: [], lists: [] };

// more: tests replace the supervisor process
export const previewRoutes = (more) => [
  { ...owner, method: "GET", path: "/api/previews", handler: livePreviews },
  { ...owner, method: "GET", path: "/api/tasks/:id/preview", handler: previewDetail },
  { ...owner, method: "POST", path: "/api/tasks/:id/preview/start", handler: (ctx, params) => startPreview(ctx, params, more) },
  { ...owner, method: "POST", path: "/api/tasks/:id/preview/stop", handler: (ctx, params) => endPreview(ctx, params, more) },
];
export const routes = previewRoutes();
