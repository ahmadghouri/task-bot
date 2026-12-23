import { listFailedCalls, listFailedOperations, listFailedWebhookEvents, listFailureCodes, listNotificationProblems } from "../data/errors.js";

const get = (path, role, numbers, handler) => ({ method: "GET", path, role, numbers, booleans: [], lists: [], handler });
const paging = ["page", "pageSize"];

export const routes = [
  get("/api/errors/operations", "viewer", paging, ({ projects }, params) => listFailedOperations({ projects }, params)),
  get("/api/errors/notifications", "viewer", paging, ({ projects }, params) => listNotificationProblems({ projects }, params)),
  get("/api/errors/codes", "viewer", [...paging, "days"], ({ projects }, params) => listFailureCodes({ projects }, params)),
  get("/api/errors/calls", "viewer", [...paging, "days"], ({ projects }, params) => listFailedCalls({ projects }, params)),
  // isOwner comes last, so a value sent with the request never counts.
  get("/api/errors/webhooks", "owner", paging, ({ projects, actor }, params) =>
    listFailedWebhookEvents({ projects }, { ...params, isOwner: actor?.role === "owner" })),
];
