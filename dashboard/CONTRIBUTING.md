# Dashboard frontend

Vite, React, TypeScript, Tailwind and the official [shadcn/ui](https://ui.shadcn.com/) components (radix base, `radix-nova` style).
The server, sign-in and roles are described in `docs/DASHBOARD.md`.

## Rules

- Only shadcn/ui components from `src/components/ui`, added with the CLI (`npx shadcn add <name>`) and not edited. No other UI library.
- Tailwind for layout, spacing and responsiveness only. Colours, borders and type come from the theme, e.g. `text-muted-foreground`, `var(--chart-1)`.
- Fetching, mapping and computing live in `.ts` files, not in JSX.
- Real data only. Say what is missing, mark inferred or unverified values, show a cut-off total as `10,000+`.
- Works at 360 px, with the keyboard, in light and dark.

## Structure

```
src/app/          navigation.ts (every page, its address and menu entry), router, shell
src/components/   shared parts: page, data-table, filters, status, links, form-field; sidebar and login from shadcn blocks
src/components/ui shadcn components
src/features/     one folder per page
src/hooks/        use-api, use-url-state, use-project, use-session
src/lib/          api (the only fetch), format, status (labels, badge variants, icons)
```

| Need | Use |
|---|---|
| Load data | `useApi<T>("/api/...", params)` with `<AsyncView>` for loading, error and empty |
| Table | `<DataTable>` and `ColumnDef` from `@/components/data-table`; the server filters and pages |
| Filters | `useUrlState` with `<FilterBar>`, `<SearchFilter>`, `<SelectFilter>`, `<DateRangeFilter>` |
| Chosen project | `useProject().projectId` |
| Links inside the dashboard | `TaskLink`, `ProjectLink`, or `useProjectHref()`, which keep the chosen project |
| Status, priority, checks | `@/components/status`; labels for options from `@/lib/status` |
| Dates, durations, numbers | `@/lib/format` |
| Form | react-hook-form with a zod schema and `<TextField>`; see `login-form.tsx` |
| Chart | `ChartContainer` from `@/components/ui/chart` with `var(--chart-n)`; one y axis, and a text or table view of the numbers |
| Change something | `api.patch`, then `reload()` and a `toast` from `sonner` |

## Add a page

`src/features/tasks` is the example to copy.

1. Data: `src/dashboard/data/<area>.js` in the root package. Takes `({ projects }, params)`, checks `params` with a strict zod schema and returns only listed fields.
2. Route: `src/dashboard/routes/<area>.js` with the lowest role that may use it. Add the area to the server's list of areas.
3. Test: `test/dashboard-<area>.test.js`. Include a project the user may not see.
4. Page: `src/features/<area>/page.tsx` with a named export, `types.ts` for the response.
5. A new page needs one entry in `src/app/navigation.ts`. `ownerOnly` hides it from others; the server still decides.

## Run

```
npm ci
npm run dev          pages on http://127.0.0.1:5173, data from the dashboard server on port 4781 (DASHBOARD_API changes that)
npm run build        type check and build into dist/, which the dashboard server serves
npm run typecheck
npm run lint
```

Use a temporary database for trying things out, never one with real tasks: set `MONGO_URI` for the dashboard server.

## Screenshots

Build, start the dashboard server on a temporary database with demo data and look at each changed page at 1440x900 and 390x844,
in light and dark. For one picture of a page that needs no sign-in:

```
msedge --headless=new --window-size=1440,900 --screenshot=C:\temp\login.png http://127.0.0.1:4781/
```

For the other pages, sign in with a browser that is driven over the DevTools protocol. The theme is `light`, `dark` or `system` in
`localStorage.theme`. Keep the tooling and the pictures outside the repository.
