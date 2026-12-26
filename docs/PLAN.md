# Plan

Phase 3 se 7 lagataar: har phase test aur local commit ke baad agla. Push, merge, deploy sirf ijazat se.

- [x] **Phase 1** Audit, critical fixes, tests
- [x] **Phase 2** MongoDB, task states, duplicate rokna, recovery
- [x] **Phase 3** Worktrees, quality gates (lint, typecheck, test, build), merge conflicts, cleanup
- [x] **Phase 4** GitHub webhooks, live Discord card, daily/weekly reports, Discord commands
- [x] **Phase 5** Agent memory (`task_memory`), Claude/Codex/Cursor handover, baqi MCP tools
- [x] **Phase 6** Admin dashboard (neeche ke rules), `users` aur permissions
- [x] **Phase 7** Multi-agent: task claims, optional local runner (default band, asli agent ke saath verify nahi hua)
- [x] **v2.12** Project ke sabaq, coder/tester/reviewer team, PR preview, app ki error se ticket, CI/CD pipeline. Asli projects par verify hona baqi

Asli GitHub/Discord par test abhi baqi hai (user ki ijazat aur webhook URL chahiye). Tab tak sab tests nakli GitHub/Discord par.

## Database rules (sab phases)

MongoDB + Mongoose. SQLite/PostgreSQL nahi. Queries paginated aur indexed. Records mein plaintext secrets nahi. Tests asli MongoDB par. Tafseel: [DATABASE.md](DATABASE.md)

## Dashboard rules (Phase 6)

React, TypeScript, Tailwind CSS, shadcn/ui, Lucide icons. Docs: https://ui.shadcn.com/

- UI sirf official shadcn/ui components se. Har element se pehle dekho ke component ya block maujood hai ya nahi, aur wahi use karo.
- Dashboard layout, sidebar, login aur navigation ke liye shadcn/ui blocks.
- Custom UI primitives nahi, shadcn components ki copy nahi. Material UI, Ant Design, Bootstrap, Chakra waghaira nahi.
- Tailwind sirf layout, spacing, responsive aur alignment ke liye. Rang, borders, typography, dark mode shadcn theme variables se. Hardcoded rang ya alag design system nahi.
- Shadcn se: sidebar, buttons, inputs, dialogs, sheets, data tables, forms, select, combobox, dropdowns, cards, badges, tabs, accordions, charts, tooltips, popovers, skeletons, toasts, pagination, command palette, empty states.
- Feature components maujooda components ko jor kar. Business logic UI se alag. Tables, forms, filters aur status mapping ek jagah, pages mein duplicate nahi.
- Saaf aur professional, responsive, har module mein ek jaisa, keyboard/accessibility, light + dark. Faltu animation ya decoration nahi.
