# Task Bot — Development Workflow MCP Server

AI agent (Claude Code / Codex / Cursor) ko task do → bot GitHub issue + branch + Discord ticket banata hai → agent branch par kaam karta hai → PR ban kar review ke liye aata hai.

## Tools

| Tool | Kaam |
|---|---|
| `start_task` | Issue + checklist + labels, feature branch (`feat/12-title`), Discord ticket. Duplicate issue/branch khud rokta hai; same title ka open issue ho to usay reuse karta hai |
| `update_task` | Issue comment + Discord update, checklist tick, `status`: blocked / in_progress |
| `finish_task` | Project ke tests chalata hai (fail → PR block, set nahi → draft PR), push + PR (`Closes #N`) + Discord "review ready" + duration |
| `resume_task` | Agent restart ke baad task wapas uthao — bachi checklist, status, agla qadam. Record na ho to issue se rebuild. `reopen: true` cancelled task kholta hai |
| `task_status` | Sab tasks ki list + durations; merged PRs ka Discord status sync |
| `setup_project` | Naye project mein pura workflow install (templates + hooks + pre-push block + test command) |

## Hifazat (guards)

- **Claude Code hook** (`src/guard.js`): `main`, `master`, base branch aur `protected_branches` par file edits, commits aur aam shell writes block. Har branch par force-push, `gh pr merge`, zabardasti branch delete aur hook bypass block.
- **Git pre-push hook**: terminal se bhi in branches par direct push block. Husky jaise apne hooks folder wale projects mein install **nahi** hota; `setup_project` saaf bata deta hai.
- **Tests**: sirf `.taskbot.json` ka `test_command` PR ko "ready" karta hai. Fail → PR nahi banta. Set nahi → PR sirf **draft**.
- **Secrets**: GitHub/Discord par jane wale text se passwords/tokens chhupaye jate hain. Test ka output Discord par jata hi nahi.
- **Records**: MongoDB mein ([docs/DATABASE.md](docs/DATABASE.md)). Database band ho to bot ruk kar batata hai, GitHub par kuch adhoora nahi banata.

**Had:** hook command parhta hai, sandbox nahi hai. Koi script ya `npm run` phir bhi file likh ya push kar sakta hai, aur Codex/Cursor par Claude ka hook chalta hi nahi. Pakki hifazat GitHub ki branch protection hai (bot usay khud nahi badalta).

## Setup (ek dafa)

1. `npm install` (ho chuka hai)
2. `.env.example` ko copy kar ke `.env` banao, Discord webhook URL daalo (optional — na ho to sirf GitHub chalega)
3. Claude Code mein register (sirf aap ko show hoga, kisi aur ko nahi):
   ```
   claude mcp add --scope user task-bot -- node "C:\path\to\task-bot\index.js"
   ```

## Har naye project mein

Project ke folder mein Claude se bolo: **"setup_project chalao"**, test command ke saath (e.g. `npm test`). Phir Claude Code restart karo.

Ye `CLAUDE.local.md`, `AGENTS.md`, `.taskbot.json`, Claude hook aur pre-push hook lagata hai. Sab `.git/info/exclude` mein hote hain, is liye repo mein kuch commit nahi hota aur office walon ko nahi dikhta. Project ki apni `AGENTS.md` ho to usay nahi chherta.

### `.taskbot.json` (sirf user badle)

```json
{ "base_branch": "develop", "test_command": "npm test", "protected_branches": ["staging"] }
```

## Zaruri baatein

- GitHub ka kaam `gh` CLI se hota hai: `gh auth login` hona chahiye
- Repo mein `origin` remote set ho aur base branch us par maujood ho
- MongoDB chal raha ho (default `127.0.0.1:27017`, database `taskbot`) ya `.env` mein `MONGO_URI`
- PR merge ka Discord card tab jata hai jab koi bot tool chale. Khud-ba-khud sync Phase 4 mein

## Code

`index.js` tools register karta hai, har tool `src/tools/` mein hai. Tests: `npm test` (nakli GitHub/Discord; apna temporary MongoDB start karta hai, `mongod` installed hona chahiye). Aage ka plan: [docs/PLAN.md](docs/PLAN.md).
