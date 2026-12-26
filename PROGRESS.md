# Task Bot — Kaam ka Record

Is file mein har session ka kaam update hota rahega.

---

## 2026-12-23 — Bot bana aur register hua

### Plan final hua
- Flow: Agent ko task do → GitHub issue + checklist → feature branch → Discord ticket → kaam → progress updates → PR (`Closes #N`) → user review/merge → issue auto-close
- Privacy decide hui: MCP **user scope** mein (sirf is PC ke is Windows user ko show hota hai, office walon ko nahi), rules `CLAUDE.local.md` mein (push nahi hoti), webhook `.env` mein (push nahi hota)

### Files bani (`task-bot/` folder)
- `index.js` — MCP server, 4 tools:
  - `start_task` — GitHub issue (Acceptance criteria checklist, labels, Branch + Assigned agent section) + feature branch (`fix/248-safepay-payout-retry` style) + Discord ticket
  - `update_task` — issue comment + checklist tick + Discord blue card
  - `finish_task` — push + PR (`Closes #N`) + Discord green "Review ready" card
  - `task_status` — repo ke sab tasks ki list
- `hook-block-main.js` — PreToolUse hook: `main`/`master` par direct Edit/Write **block**
- `templates/CLAUDE.local.md` — Claude ke liye workflow rules (har project mein copy karna)
- `templates/AGENTS.md` — Codex/Cursor ke liye wahi rules
- `templates/settings.local.json` — hook config (project ki `.claude/settings.local.json` mein daalna)
- `.env.example`, `.gitignore`, `README.md` (pura setup guide)

### Mockup ke mutabiq upgrade
- Labels: type (Bug/Feature/...), priority (High/Medium/Low priority), `extra_labels` (Backend waghaira) — rang ke saath auto-create
- Issue body: "Acceptance criteria" heading, `## Branch` section, `**Assigned agent:**` line
- Discord: plain text ki jagah **embed cards** "DevFlow Bot" naam se — Project / Agent / Priority / Type / Branch / Status fields; Status: 🟠 In Progress → 🟣 Review
- Forum channel ho to har task ka apna thread (ticket), text channel ho to plain fallback

### Tests
- ✅ MCP handshake smoke test — charon tools register
- ✅ `node --check` syntax pass
- ✅ `claude mcp add --scope user task-bot` — **Connected**

### v2.0 — 9 improvements (user ki list ke mutabiq)
**High priority:**
- ✅ Duplicate prevention — 3 checks: state mein chalta task, GitHub par same-title open issue (reuse karta hai, dobara nahi banata), existing local/remote branch
- ✅ Uncommitted changes par branch switch block (`start_task` + `resume_task` dono)
- ✅ `main` par shell guard — hook ab Bash/PowerShell bhi check karta hai: `git commit/push/merge/rebase`, `sed -i`, `tee`, `>`/`>>` redirects (sivae `/dev/null`), `rm/mv/cp` sab block; kisi bhi branch se `git push origin main` block; `setup_project` git **pre-push hook** bhi install karta hai (terminal se bhi push block)
- ✅ Failed tests par `finish_task` block — `test_command` param ya `.taskbot.json` se; fail par red Discord card + PR nahi banta
- ✅ Failure recovery — GitHub calls par transient-error retry; push par retry; "PR already exists" par existing PR reuse; Discord par 3x retry (429 rate-limit respect) + fail hone par message **queue** mein save, agle message ke saath auto-flush
- ✅ Restart resume — naya `resume_task` tool: task state, bachi checklist, status, agla qadam; state file ghum ho to branch naam se issue dhoond kar rebuild

**Medium priority:**
- ✅ PR merge → Discord auto-update — `syncMerged()` har `start_task`/`task_status`/`resume_task` par review-wale tasks ke PR check karta hai; merged → 🎉 purple "Done" card
- ✅ Repo/base auto-detect — `project_dir` ab optional (cwd default), repo-root normalize, base branch GitHub se detect
- ✅ Time tracking — start/end time + duration state mein; PR body, Discord cards aur `task_status` mein dikhta hai

### Naya tool: `setup_project`
Ek command mein naye project ka pura setup: templates copy, Claude hook (`.claude/settings.local.json`), git pre-push hook, `.taskbot.json` (test command), `.gitignore`.

### Tests (v2.0)
- ✅ Syntax + MCP smoke test — ab 6 tools register
- ✅ Hook ke 10 scenario test (temp repo mein): main par commit/sed/redirect/Write block; feature branch par allow; `> /dev/null` ka false positive mila aur fix hua

### v2.1 — Phase 1: audit aur critical fixes

**Upar ke v2.0 record ki 3 baatein ghalat thin (audit mein pata chala):**
- "Terminal se bhi push block": husky wale projects mein nahi hota. Ab setup saaf batata hai.
- "Failed tests par PR block": agent `test_command` badal kar bypass kar sakta tha. Ab nahi.
- "Merge par Discord auto-update": sirf tab jab koi bot tool chale. Ye ab bhi aisa hi hai (Phase 4).

**Theek hua:**
- Existing issue ki description ab nahi mit-ti; bot sirf apne hisse mein likhta hai
- `setup_project` ke baad repo clean rehta hai, `start_task` foran chalta hai; private files `.git/info/exclude` mein
- Test gate sirf project config se; config na ho to draft PR
- Secrets chhupana; test output Discord par nahi jata
- Kharab state/settings file overwrite nahi hoti; state par lock + `.bak`
- Discord outbox: message pehle save, phir send; tarteeb se
- Worktree crash, Urdu titles ka ghalat duplicate, search fail par duplicate issue
- Hook dobara likha: naya folder, `git -C`, `Set-Content`, `node -e`, `gh pr merge`, force-push, custom base branch; `feat/main-nav` jaise ghalat blocks khatam
- Feature branch ab base branch ko track nahi karti
- `index.js` (708 lines) → `src/` ke chhote modules
- Automated tests: `npm test` (120 pass, nakli GitHub/Discord)
- Local git repo: `main` = purana v2.0, `phase-1` = ye kaam. Push nahi hua

**Abhi tak nahi hua:** asli GitHub/Discord par test.

### v2.2 — Phase 2: MongoDB
- JSON file ki jagah MongoDB + Mongoose: 11 collections, validation, unique indexes, transactions ([docs/DATABASE.md](docs/DATABASE.md))
- `webhook_events`, `task_memory`, `users` ka sirf schema bana hai; istemal Phase 4, 5, 6 mein
- Task states: planning, in_progress, testing, testing_failed, blocked, review, merged, completed, cancelled; ghalat tabdeeli band
- Crash ke baad `start_task` wahin se chalta hai, dobara issue nahi banata
- Discord retry backoff ke saath, bot khula ho to khud
- Naye options: `update_task` status, `resume_task` reopen, `task_status` page
- Migration: `npm run migrate` (dry run, backup, dobara chalana safe). Is PC ke Claude projects mein koi purani file nahi mili
- Tests ne ek leak pakri: `test_command` mein likha secret database mein ja raha tha. Theek
- Tests: 136 pass, alag temporary MongoDB par, nakli GitHub/Discord. Asli bot local MongoDB se connect hua
- Plan mein MongoDB aur shadcn/ui rules: [docs/PLAN.md](docs/PLAN.md)
- Local branch `phase-2`. Push nahi hua

### v2.3 — Phase 3: quality checks aur worktrees
- Lint, typecheck, test, build khud detect; PR se pehle sab chalte hain; naya tool `run_task_checks`
- Fail check base branch par bhi fail hai ya nahi (`setup_command` set ho to)
- User ki manzoor ki hui failures (`allow_failures`), PR mein saaf likhi hui
- `start_task` `worktree: true`: har agent ka alag folder
- Merge conflict PR se pehle pakra jata hai
- `cleanup_task`: merged task ki safe safai; `hotfix` branch
- **Kamzori:** pehli test command agent `setup_project` se set kar sakta hai, is liye `.taskbot.json` ek dafa khud dekhein
- Tests: 188 pass, nakli GitHub/Discord par

### v2.4 — Phase 4: webhooks, Discord sync, reports
- GitHub webhooks (`npm run server`): signature check, duplicate event rad, PR merge/review/CI/issue se task khud update
- Discord ka pehla card live: status, checklist, tests, PR, review, CI, duration
- Daily/weekly English reports: do naye tools aur `npm run report`
- Optional Discord bot, 7 commands, sirf ijazat wale users aur channels
- `update_task` ab cancelled task ko chupke se nahi kholta; is ke liye `resume_task` reopen
- Alag security review: 10 bugs, 9 theek (report mein merge ki sahi tareekh, haath se khola PR, CI ka ghalat pass, lambe text par atakna, folder paths). 10wan (Discord message kabhi do dafa) docs mein likha hai
- Security: `.env` file mein likhe secrets bhi ab output se chhupte hain (pehle sirf PC ke environment wale)
- **Ghalti jo hui aur theek ki:** banate waqt test ki kharabi se 3 dafa asli `gh` chala, sirf farzi repos (`x/demoN`) parhne ke liye. Kuch likha nahi gaya. Ab wo test asli GitHub tak pohanch hi nahi sakta
- Tests: 240, nakli GitHub/Discord par. Aakhri full run mein 238 mein se 237 pass: ek test ki apni ghalti thi (nakli message ids takra rahi thin), theek kar ke us ki file dobara 2 dafa chalayi, 26/26 pass
- **Verify nahi hua:** asli GitHub webhook, asli Discord card edit, asli Discord bot login

### v2.5 — Phase 5: agent memory aur handover
- 7 naye tools: `get_project_context`, `find_existing_task`, `get_task_context`, `save_task_memory`, `create_subtask`, `report_blocker`, `report_tests`
- Doosra agent (Claude, Codex, Cursor) task wahin se utha sakta hai: requirements, faisle, plan, blocker, agla kadam
- Memory mein secrets chhupa diye jate hain; purani memory badalti nahi, sirf nayi judti hai
- Subtasks aur dependencies (`parent`, `depends_on`)
- Agent ka bataya hua test result alag likha jata hai aur kabhi "pass" nahi gina jata; ginti sirf bot ke chalaye checks ki
- Tests: 262/262 pass, nakli GitHub/Discord par
- **Verify nahi hua:** asli Claude se Codex/Cursor ko handover

### v2.6 — Phase 6: dashboard
- 14 pages ban gaye: overview, projects, tasks, board, issues/PRs, test reports, analytics, agents, errors, integrations, reports, users, audit log, task detail
- Sirf official shadcn/ui, light aur dark, desktop aur phone
- Login: password ka sirf hash, 12 ghante ka session, ghalat koshishon par rok. Har user sirf apne projects dekhta hai. Sign-up nahi, users `npm run dashboard:user` se
- Sirf isi PC par khulta hai (`127.0.0.1:4781`)
- Compile, lint aur build pass. Poora test suite: 433/433 pass, nakli GitHub/Discord par
- Farzi data par har page ki desktop (light) aur phone (dark) tasveer dekhi. Mili kamiyan theek ki: board ka side scroll, halke chart rang, errors page ke fazool scroll arrows
- Browser mein click kar ke dekha: login, user edit, project dena, sign out, viewer ki rokein, date filter, tabs
- **Verify nahi hua:** asli data ke saath, asli Windows terminal mein password likhna, HTTPS proxy, screen reader

### v2.7 — Phase 7: multi-agent aur optional runner
- Task claim: ek task par ek waqt mein ek agent. `claim_task`, `release_task`, had `max_agents` (default 3)
- Optional local runner: `request_run`, `run_status`, `stop_run`. Default band; har run user apne terminal mein manzoor karta hai; sirf files badalta hai
- Tests: jurne ke baad full run mein 489 mein se 486 pass, nakli GitHub/Discord par. 3 fail tests ki wajah se the: 2 handover tests pehla session band nahi karte the (ab claim ki wajah se zaroori hai), 1 ka waqt bohat tang tha. Tests theek kar ke dono files dobara chalayi, 30/30 pass. Full suite us ke baad dobara nahi chala
- **Is PC par runner abhi nahi chalega:** Claude Code 2.1.121 hai, 2.1.314 ya naya chahiye
- **Verify nahi hua:** asli agent ka run, aur ye ke agent apne folder se bahar ki files nahi parh sakta

### v2.8 — Har project ka apna Discord channel
- Dashboard → Integrations → Discord channels: owner har project ka webhook add, change ya remove kar sakta hai. Restart nahi chahiye
- Jis project ka apna webhook na ho us ke tickets aam channel mein jate hain
- URL save hone se pehle Discord se check hoti hai, sirf `.env` mein rehti hai aur dobara nazar nahi aati. Audit log mein sirf ye ke kis ne badla
- `setup_project` aur `get_project_context` batate hain ke project kis channel mein jata hai
- Tests: 493 mein se 492 pass. 1 fail webhook server ka purana test tha (connection toot gaya); us ki file dobara 3 dafa chalayi, har dafa 26/26 pass
- Browser mein farzi data aur nakli Discord ke saath add, ghalat URL, change aur remove dekhe
- **Verify nahi hua:** asli Discord URL ke saath ye page

### v2.9 — Dashboard asaan kiya
- Home: sab se upar "Your turn", har task ke saath ek jumla ke kya karna hai aur ek button. Neeche agents ka chalta kaam aur taaza khabrein. "How it works" 4 qadam mein
- Menu: roz ke 4 pages (Home, Tasks, Board, Projects), Settings, aur baqi sab "More" ke andar
- Tasks: tabs (All, Need you, Agents working, Done) aur "What next" column. Baqi filters "More filters" mein
- Task page: sab se upar agla qadam; branch, CI, Discord waghera "Technical details" mein
- Rang: shadcn/ui ka blue theme. Koi page ya data nahi hataya
- Tests: dashboard ke 174/174 pass, typecheck, lint, build pass. Browser mein farzi data par desktop aur phone dekhe

### v2.10 — Rozana ki rukawatein kam
- **Purana bot khud ruk jata hai:** asli istemal mein ek purani window ka bot POS ki updates ghalat channel mein bhej raha tha. Ab version badalte hi purana process Discord par kuch nahi bhejta aur reload ka kehta hai
- **Task ke baghair kaam nahi:** Claude ka hook bina task wali branch par file change aur commit rokta hai (`require_task`)
- **Mention:** PR tayyar, tests fail, kaam ruka ya task bhoola hua ho to user ko mention; baqi messages bina awaz ke. Dashboard mein "Call me in Discord"
- **Yaad dehani:** 12 ghante khamosh task par agla qadam likh kar message, din mein ek dafa, zyada se zyada 3
- Tests: poora suite 501 mein se 500 pass, nakli GitHub/Discord par. 1 fail purana test tha jise nayi `require_task` line ka pata nahi tha; theek kar ke us ki file dobara chalayi, sab pass. Dashboard ka naya card browser mein desktop aur phone par dekha
- v2.10.1: bot ke bahar banaya aur merge kiya PR bhi pehchana jata hai. Warna yaad dehani se pehle ki GitHub check task ko "cancelled" likh deti
- **Verify nahi hua:** asli Discord par mention aur bina awaz ke message

### v2.11 — Rozana ka flow
- **Dashboard se naya task:** "New task" form, GitHub issue aur Discord ticket ke saath, kaam line mein
- **Agent khud uthaye:** naya tool `next_task` ("agla task uthao"). Alag runner ke bajaye user ki apni khuli Claude chat, is liye guards aur PR ka tareeqa wahi
- **Merge ki khabar bina tunnel:** har 2 minute GitHub se poochna. Haath se bana PR aur band issue bhi
- **Subah ka khulasa** har Discord channel mein
- **Screenshots:** Discord par, aur private repo ho to PR mein
- **Phone se dashboard:** `npm run phone` (Tailscale)
- Dashboard ka process bhi ab ye background kaam karta hai
- Tests: poora suite 508 mein se 505 pass, nakli GitHub/Discord par. 1 fail test ke setup ki wajah se tha (do tests ka saanjha database), theek kiya. 2 waqt par tike purane tests the, alag se 3 dafa chalaye, har dafa pass. "New task" form farzi data par desktop aur phone par dekha
- **Verify nahi hua:** asli GitHub par tasveer ka PR mein nazar aana, asli Discord par tasveer aur khulasa, asli Tailscale aur phone

### v2.12 — Seekhna, team, preview, incidents, CI/CD
- **Sabaq:** fail ho kar theek hue checks, hal hue bugs/blockers aur agent review ki baatein yaad, milte julte naye task par agent ko dikhti hain. Naya tool `record_lesson`, dashboard par "Lessons" page ([docs/LESSONS.md](docs/LESSONS.md))
- **Team:** coder, tester (apni branch) aur reviewer (exact commit). `start_team`, `join_team`, `submit_review`; `require_review` on ho to approval ke baghair PR draft ([docs/TEAM.md](docs/TEAM.md))
- **Preview:** PR ka app merge se pehle dashboard se chalana, phone (Tailscale) ya user ki ijazat se public link ([docs/PREVIEW.md](docs/PREVIEW.md))
- **Incidents:** app ki error signed request se aati hai, ek error ka ek ticket, fix ke baad wapas aaye to naya task. Public repo ke issue mein error ka paigham nahi jata ([docs/INCIDENTS.md](docs/INCIDENTS.md))
- **CI/CD:** is repo ka GitHub Actions workflow, `ci_status`, `setup_ci`, `require_ci`. Deploy template sirf haath se, manzoori ke saath ([docs/CI.md](docs/CI.md))
- CI fail ho ya agent review tabdeeli maange to bot kisi bhi project mein "merge karo" nahi kehta
- Tests: poora suite 608 mein se 607 pass, nakli GitHub/Discord par. 1 preview test sirf PID dekhta tha; ab PID, waqt aur program teeno dekhta hai, us ke baad 13/13. Aakhri tabdeeliyon ke baad mutalliqa files dobara: sab pass. Dashboard farzi data par desktop aur phone par dekha
- **Verify nahi hua:** asli Claude session mein subagents, asli app ka preview, Tailscale/cloudflared, asli app se error, asli Discord par naye cards, doosre projects mein bana workflow

### Baqi kaam (pending)
- [x] Asli test, alag private repo aur asli Discord webhook par: setup, issue, branch, checklist update, checks (2/2 pass), PR. Bot ne Discord par har qadam "done" bataya
- [ ] Asli test baqi: merge ke baad ki haalat, GitHub webhooks, Discord bot, do agents ka handover, runner
- [ ] PR #1 (phase-2 → main) merge: sirf user karega
