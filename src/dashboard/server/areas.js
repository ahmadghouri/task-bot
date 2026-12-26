// Every area of the dashboard, by the name of its file in ../routes. A file that is not listed here answers nothing.
export const AREAS = [
  "agents", "analytics", "audit", "board", "discord-channels", "discord-mention", "errors", "incidents", "integrations", "lessons", "overview", "previews", "projects", "pulls", "reports", "task-detail", "tasks", "test-reports", "users",
];

export async function loadRoutes(areas = AREAS) {
  const files = await Promise.all(areas.map((area) => import(`../routes/${area}.js`)));
  return files.flatMap(({ routes }, i) => {
    if (!Array.isArray(routes)) throw new Error(`src/dashboard/routes/${areas[i]}.js exports no routes`);
    return routes;
  });
}
