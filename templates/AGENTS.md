# Task Bot Workflow (Codex / Cursor / doosre agents ke liye)

Is project mein `task-bot` MCP server ke tools se kaam hota hai:

1. Code change se pehle `start_task` (title, description, checklist khud likho) — issue + branch + Discord ticket banta hai.
2. `main`/`master` par direct kaam mana hai.
3. Bare steps ke baad `update_task`.
4. Kaam mukammal → commit → `finish_task` (PR banta hai). Merge user karega, agent nahi.
5. Restart ke baad `resume_task`. Force-push mana hai, aur `.taskbot.json` sirf user badalta hai.
6. Commit ya PR mein AI ka naam nahi. `finish_task` push karta hai, is liye pehle user se poocho.
