# Task Bot — Development Workflow MCP Server

AI agent (Claude Code / Codex / Cursor) ko task do → bot GitHub issue + branch + Discord ticket banata hai → agent branch par kaam karta hai → PR ban kar review ke liye aata hai.

## Tools

| Tool | Kaam |
|---|---|
| `start_task` | Issue + checklist + labels, feature branch (`feat/12-title`), Discord ticket. Duplicate issue/branch khud rokta hai; same title ka open issue ho to usay reuse karta hai |
| `next_task` | Dashboard par likhe tasks mein se agla uthao aur shuru karo |
| `update_task` | Issue comment + Discord update, checklist tick, `status`: blocked / in_progress |
| `run_task_checks` | Lint, typecheck, test, build chalata hai. Status nahi badalta, PR nahi banata |
| `finish_task` | Merge conflict check, sab checks (fail → PR block), push + PR (`Closes #N`) + Discord |
| `resume_task` | Agent restart ke baad task wapas uthao — bachi checklist, status, agla qadam. Record na ho to issue se rebuild. `reopen: true` cancelled task kholta hai |
| `task_status` | Sab tasks ki list + durations; merged PRs ka Discord status sync |
| `setup_project` | Naye project mein pura workflow install (templates + hooks + pre-push block + test command) |
| `cleanup_task` | Merged task ka worktree aur local branch hatata hai. Pehle sirf dikhata hai; `confirm: true` par hatata hai. Remote branch nahi chherta |
| `get_project_context` | Repo, base branch, stack, checks, instruction files, chalte tasks. Kuch badalta nahi |
| `find_existing_task` | Bot ke tasks aur GitHub issues mein text, issue number ya branch se dhoondo |
| `get_task_context` | Poora handover: requirements, faislay, plan, bugs, rukawatein, agla qadam, badli files, checks, PR. Record ko asal repo se milata hai |
| `save_task_memory` | Faislay, plan, bugs, fixes, baqi kaam, agla qadam likho; purani entry supersede/resolve karo |
| `create_subtask` | Task ka alag hissa: apna issue, branch, folder aur PR. `depends_on` se dependencies |
| `report_blocker` | Task blocked + issue comment + Discord + memory entry |
| `report_tests` | Bot ke bahar chale tests ki report. Verified **nahi**: gate pass nahi karti, reports mein nahi ginti |
| `claim_task`, `release_task` | Agla tayyar subtask (ya diya hua task) apne naam karo, ya chhoro. Ek task par ek waqt mein ek agent |
| `request_run` | Local runner se kaam ki darkhwast. Kuch chalata nahi: user apne terminal mein manzoor karta hai ([docs/RUNNER.md](docs/RUNNER.md)) |
| `run_status` | Runner ki halat, runs ki list, badli hui files aur nateeja |
| `stop_run` | Run ya us ki darkhwast foran roko |
| `start_team` | Task par coder, tester aur reviewer ki team. Tester ko apni branch aur folder milta hai. Bot khud koi agent shuru nahi karta ([docs/TEAM.md](docs/TEAM.md)) |
| `join_team` | Apna role lo: us ka kaam, qaide, aur reviewer ke liye exact commit |
| `submit_review` | `approve` ya `changes_requested`, sirf usi commit ke liye. Merge nahi karta |
| `record_lesson` | Is task se seekhi hui baat poore project ke liye likho (evidence lazmi). Check, bug, blocker aur review ke sabaq bot khud uthata hai ([docs/LESSONS.md](docs/LESSONS.md)) |
| `ci_status` | PR ke CI ka taaza nateeja, fail ho to log ka aakhri hissa ([docs/CI.md](docs/CI.md)) |
| `setup_ci` | Project ke liye GitHub Actions workflow ka preview; `write: true` par task branch mein file. Maujooda workflow kabhi nahi badalta |
| `get_daily_report`, `get_weekly_report` | Client ko bhejne layak English report: mukammal, chalta aur ruka hua kaam, PRs, tests, waqt |

Upar ke naye tools (`get_project_context` se `report_tests` tak) ka jawab text ke saath `structuredContent` (JSON) mein bhi aata hai.

## Ek agent se doosre ko (handover)

1. Pehla agent kaam ke dauran `save_task_memory` chalata hai. Asal requirements `start_task` khud save karta hai.
2. Doosra agent (Claude Code, Codex, Cursor) `resume_task` chalata hai: task us ke naam ho jata hai, handover history mein likha jata hai, aur bot batata hai ke record ke baad kya badla (naye commits, rebase, uncommitted changes, band issue, purana record).
3. `get_task_context` sirf dikhata hai, task kisi ke naam nahi karta.

**Memory mein kya nahi jata:** passwords/tokens, email, phone, card number aur code blocks nikal diye jate hain, lekin sirf jaane pehchane andaz mein. Aam jumle mein likha password, kisi ka naam ya pata, ya chhota code bot nahi pehchan sakta: agent khud na likhe.

## Hifazat (guards)

- **Claude Code hook** (`src/guard.js`): `main`, `master`, base branch aur `protected_branches` par file edits, commits aur aam shell writes block. Har branch par force-push, `gh pr merge`, zabardasti branch delete aur hook bypass block.
- **Task lazmi** (`"require_task": true`, `setup_project` khud lagata hai): jis branch ka koi chalta task na ho us par Claude na file badal sakta hai na commit. Jawab 10 minute yaad rehta hai. Band karna ho to user `.taskbot.json` mein `false` kare. Pehle se set projects mein `setup_project` dobara chalane par lagta hai.
- **Purana process**: bot ka version badle to pehle se khule bots Discord par kuch nahi bhejte, messages queue mein rakhte hain aur batate hain ke window reload karein.
- **Git pre-push hook**: terminal se bhi in branches par direct push block. Husky jaise apne hooks folder wale projects mein install **nahi** hota; `setup_project` saaf bata deta hai.
- **Checks**: sirf `.taskbot.json` ke checks PR ko "ready" karte hain. Koi fail → PR nahi banta. `test` set nahi → PR sirf **draft**. Fail check user ki likhi ijazat se guzar sakta hai, lekin PR mein FAIL hi likha aata hai.
- **Secrets**: GitHub/Discord par jane wale text se passwords/tokens chhupaye jate hain. Test ka output Discord par jata hi nahi.
- **Records**: MongoDB mein ([docs/DATABASE.md](docs/DATABASE.md)). Database band ho to bot ruk kar batata hai, GitHub par kuch adhoora nahi banata.

**Had:** hook command parhta hai, sandbox nahi hai. Koi script ya `npm run` phir bhi file likh ya push kar sakta hai, aur Codex/Cursor par Claude ka hook chalta hi nahi. Pakki hifazat GitHub ki branch protection hai (bot usay khud nahi badalta). Test command pehli dafa `setup_project` se set hoti hai, is liye setup ke baad `.taskbot.json` ek dafa khud dekh lein: agent ghalat command (e.g. `exit 0`) de sakta hai.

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
{
  "base_branch": "develop",
  "protected_branches": ["staging"],
  "require_task": true,
  "checks": { "lint": "npm run lint", "typecheck": "npx tsc --noEmit", "test": "npm test", "build": "npm run build" },
  "setup_command": "npm ci",
  "allow_failures": [{ "check": "lint", "reason": "purane errors", "until": "2027-01-31" }]
}
```

- `checks`: `setup_project` khud dhoond kar likhta hai. Purana `test_command` bhi chalta hai.
- `setup_command`: set ho to bot fail hone wala check base branch par bhi chala kar batata hai ke failure naya hai ya pehle se tha.
- `allow_failures`: user ki ijazat, wajah aur aakhri tareekh ke saath.
- `require_review` (default `false`): agent review ke approval ke baghair PR draft rehta hai. `max_review_rounds` default 3.
- `require_ci` (default `false`): `true` ya checks ke naam, e.g. `["ci"]`. CI pass hone tak bot PR ko merge ke liye tayyar nahi kehta. Asli taala GitHub ki branch protection hai.
- `preview`: task ka app merge se pehle chala kar dekhna ([docs/PREVIEW.md](docs/PREVIEW.md)).

## Kai agents ek saath

`start_task` ko `worktree: true` do: task `<repo>-worktrees/<issue>-<naam>` folder mein khulta hai aur aap ka mojooda folder waisa hi rehta hai. Us folder mein dependencies khud install karni hoti hain, aur `.env` copy nahi hoti. Git 2.38 ya naya chahiye.

Ek task par ek waqt mein ek agent: `start_task`, `resume_task` aur `claim_task` task us agent ke naam karte hain, session band ho to khud khali. `CLAIMED` aaye to user se poocho; `takeover: true` sirf user ke kehne par. Had: `.taskbot.json` mein `"max_agents": 3`. Khula session claim rakhta hai, is liye Claude se Codex par jane se pehle purana session band karo ya `release_task` chalao.

## Optional hisse

| Command | Kaam | Tareeqa |
|---|---|---|
| `npm run server` | GitHub webhooks: PR merge, review, CI aur issue band hone par task aur Discord card foran update | [docs/WEBHOOKS.md](docs/WEBHOOKS.md) |
| `npm run server` + `INCIDENT_SECRET_...` | App ki error khud bug ticket ban jati hai; dobara aaye to sirf ginti, fix ke baad wapas aaye to naya task | [docs/INCIDENTS.md](docs/INCIDENTS.md) |
| `npm run discord-bot` | Discord commands: `/tasks /status /blocked /review /today /weekly /resume`. Sirf dekhne ke liye, sirf ijazat wale users aur channels | [docs/DISCORD_BOT.md](docs/DISCORD_BOT.md) |
| `npm run report -- daily` | Terminal se report. `weekly`, `--date`, `--project`, `--all` bhi | |
| `npm run dashboard` | Browser mein dashboard: projects, tasks, board, PRs, checks, analytics, errors, reports, users, audit log. Pehle `npm run dashboard:build` aur `npm run dashboard:user -- email --role owner` | [docs/DASHBOARD.md](docs/DASHBOARD.md) |
| `npm run runner` | Local runner: aap ki manzoori se Claude Code ek task par kaam kare. **Default band**, sirf files badalta hai. Agent ka apne folder tak mehdood hona abhi sabit nahi | [docs/RUNNER.md](docs/RUNNER.md) |

## Kai projects, kai Discord channels

1. Har project ke folder mein ek dafa "setup_project chalao". Bot har project ke tasks alag rakhta hai.
2. Har channel ka apna webhook banayein. Phir dashboard → **Discord and settings** → **Discord channels** mein project ke saamne **Add webhook** dabayein aur URL paste karein. Bot Discord se pooch kar save karta hai, restart nahi chahiye.
3. Dashboard ke baghair: bot ki `.env` mein khud likhein. Naam ka aakhri hissa GitHub repo ka naam hai, bare huroof mein, `-` aur `.` ki jagah `_`. `setup_project` sahi naam bata deta hai:
   ```
   DISCORD_WEBHOOK_URL=https://discord.com/api/webhooks/...
   DISCORD_WEBHOOK_URL_MY_SHOP=https://discord.com/api/webhooks/...
   DISCORD_WEBHOOK_URL_ADMIN_PANEL=https://discord.com/api/webhooks/...
   ```

`DISCORD_WEBHOOK_URL` aam channel hai: jis project ki apni line na ho wo wahan jata hai. URL wali line mein aage kuch aur (comment bhi) na likhein. Do projects ek hi URL bhi use kar sakte hain. Channel badalna ho to pehle us project ke chalte tasks khatam karein: un ke ticket purane channel mein hain. Ek hi naam ke do repo (alag owners) ek hi line use karte hain.

Discord ka pehla card hamesha task ki taaza halat dikhata hai. Baqi updates usi ticket ke andar aate hain.

## Rozana ka istemal

1. **Kaam likhein:** dashboard → **New task**. GitHub issue aur Discord ticket ban jata hai, kaam line mein lag jata hai.
2. **Kaam shuru karwayein:** project ki Claude chat mein kahein `agla task uthao` (tool `next_task`). Pehle high priority, phir purana. Claude khud baar baar uthaye to: `/loop 15m agla task uthao`. Wo chat khuli rehni chahiye, aur har naye kaam se pehle pichla PR ban chuka ho.
3. **Merge karein:** mention aaye to PR dekh kar merge karein. Merge hamesha aap karte hain.

- **GitHub ki khabar:** bot har 2 minute (`TASKBOT_POLL_SECONDS`) baad GitHub se poochta hai, is liye merge, band issue aur haath se bane PR khud pata chal jate hain. Webhook ya tunnel zaroori nahi.
- **Subah ka khulasa:** 9 baje ke baad (`TASKBOT_SUMMARY_HOUR`, `off` = band) har channel mein ek message: aap ke zimme kya hai, kal kya merge hua, kya chal raha hai, line mein kya hai.
- **Tasveerein:** UI badle to agent `finish_task` ko `screenshots` deta hai. Discord par hamesha jati hain. Private repo mein PR par bhi lagti hain (alag branch `task-bot-screenshots` mein, jo kabhi merge nahi hoti). Public repo mein PR par nahi, jab tak `.taskbot.json` mein `"public_screenshots": true` na ho: wahan har koi dekh sakta hai. Bot tasveer ke andar likha private data nahi pehchan sakta.
- **Preview:** merge se pehle task ka app apne computer par chala kar dekhein. `.taskbot.json` mein `preview` likhein, phir dashboard mein task khol kar **Start preview** dabayein. Phone (Tailscale) aur public link alag se on hote hain. Branch ka code aap ke PC par chalta hai: khatre [docs/PREVIEW.md](docs/PREVIEW.md) mein parh lein.
- **Phone se dashboard:** `npm run phone`, tafseel [docs/DASHBOARD.md](docs/DASHBOARD.md).

Ye sab tab chalta hai jab dashboard (`npm run dashboard`), `npm run server` ya koi Claude window khuli ho.

## Kab bulaye, kab yaad dilaye

- **Mention:** dashboard → **Discord and settings** → **Call me in Discord** mein apni Discord user ID daalein (ya `.env` mein `DISCORD_MENTION_USER`). PR tayyar ho, tests fail hon, kaam ruk jaye ya task bhool jaye to aap ko mention aata hai; baqi messages bina awaz ke aate hain.
- **Yaad dehani:** 12 ghante (`TASKBOT_REMIND_HOURS`, `0` = band) kisi task par kuch na ho to agla qadam likh kar message aata hai. Phir har 24 ghante baad, zyada se zyada 3 dafa, sirf subah 9 se raat 9 tak. Pehle GitHub dekha jata hai, is liye merge ho chuke kaam ki yaad dehani nahi aati. Sirf tab chalta hai jab dashboard, `npm run server` ya koi Claude window khuli ho.

## Zaruri baatein

- GitHub ka kaam `gh` CLI se hota hai: `gh auth login` hona chahiye
- Repo mein `origin` remote set ho aur base branch us par maujood ho
- MongoDB chal raha ho (default `127.0.0.1:27017`, database `taskbot`) ya `.env` mein `MONGO_URI`
- PR merge ka Discord update chand minute mein jata hai. Foran chahiye to webhooks lagayein

## Code

`index.js` tools register karta hai, har tool `src/tools/` mein hai. Tests: `npm test` (nakli GitHub/Discord; apna temporary MongoDB start karta hai, `mongod` installed hona chahiye). Aage ka plan: [docs/PLAN.md](docs/PLAN.md).
