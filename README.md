# Task Bot — Development Workflow MCP Server

AI agent (Claude Code / Codex / Cursor) ko task do → bot GitHub issue + branch + Discord ticket banata hai → agent branch par kaam karta hai → PR ban kar review ke liye aata hai.

## Tools

| Tool | Kaam |
|---|---|
| `start_task` | Issue + checklist + labels, feature branch (`feat/12-title`), Discord ticket. Duplicate issue/branch khud rokta hai; same title ka open issue ho to usay reuse karta hai |
| `update_task` | Issue comment + Discord update, checklist tick |
| `finish_task` | Tests chalata hai (fail → PR block), push + PR (`Closes #N`) + Discord "review ready" + duration |
| `resume_task` | Agent restart ke baad task wapas uthao — bachi checklist, status, agla qadam. State ghum ho to issue se rebuild |
| `task_status` | Sab tasks ki list + durations; merged PRs ka Discord status sync |
| `setup_project` | Naye project mein pura workflow install (templates + hooks + pre-push block + test command) |

## Hifazat (guards)

- **Claude Code hook**: `main`/`master` par file edits block + shell se changes block (`git commit/push/merge`, `sed -i`, `>` redirects, `rm/mv/cp`) + kisi bhi branch se `git push origin main` block
- **Git pre-push hook** (`setup_project` install karta hai): terminal se bhi main/master par direct push block
- **Uncommitted changes** par `start_task`/`resume_task` branch switch nahi karte
- **Tests fail** → `finish_task` PR nahi banata (test command `.taskbot.json` mein)
- **Network fail** → GitHub calls retry hote hain; Discord messages queue mein save ho kar agli dafa khud chale jate hain

## Setup (ek dafa)

1. `npm install` (ho chuka hai)
2. `.env.example` ko copy kar ke `.env` banao, Discord webhook URL daalo (optional — na ho to sirf GitHub chalega)
3. Claude Code mein register (sirf aap ko show hoga, kisi aur ko nahi):
   ```
   claude mcp add --scope user task-bot -- node "c:\Users\GLB\Desktop\New folder (2)\task-bot\index.js"
   ```

## Har naye project mein (jahan ye workflow chahiye)

Project ke folder mein Claude se bolo: **"setup_project chalao"** (test command bhi bata do, e.g. `npm test`) — wo khud sab install kar dega: `CLAUDE.local.md`, `AGENTS.md`, main-block hook, git pre-push hook, `.taskbot.json`, `.gitignore`.

Bas. Ab us project mein Claude se bolo "X feature banao" — wo khud `start_task` se shuru karega.

## Zaruri baatein

- GitHub ka kaam `gh` CLI se hota hai — `gh auth login` hona chahiye (abhi `ahmadghouri` logged in hai)
- Repo ka GitHub par hona zaruri hai (`git remote` set ho)
- `.env` aur `CLAUDE.local.md` kabhi push nahi hote — webhook private rehta hai
- Task ka record `.git/taskbot-state.json` mein rehta hai (ye bhi push nahi hota)
