# Database (MongoDB + Mongoose)

Default: `mongodb://127.0.0.1:27017/taskbot`. Atlas ya doosra server: `.env` mein `MONGO_URI`. Replica set zaroori hai (transactions ke liye); Atlas mein pehle se hota hai.

## Pehle kya tha (audit)

Har repo ki `.git/taskbot-state.json` mein tasks aur Discord queue, lock files ke saath. Masle: history nahi, doosri clone ko task nazar nahi aata, crash ke baad adhoora start yaad nahi rehta, Discord retry sirf agli tool call par.

## Collections

| Collection | Kya | Unique | Likhta kaun hai |
|---|---|---|---|
| `projects` | Repo, base branch, test command, aakhri task number | `key` (github.com/owner/repo) | Har tool |
| `tasks` | Task, issue, branch, status, PR, waqt | Chalte tasks mein title, issue, branch; `number` | Tools |
| `task_events` | Status history, progress | task + seq | Har task change |
| `notification_jobs` | Discord queue. Har task ka ek `card` job (seq 0) bhi | task + seq | Har task change, worker |
| `operations` | Issue/PR banane ka record | `key` | start, finish |
| `test_runs` | Check, command, exit code, waqt, commit, pass/fail ginti, `source` | | finish, run_task_checks, report_tests |
| `agent_sessions` | Kaunsa agent, aakhri baar kab | | Har tool |
| `audit_logs` | Har tool call ka nateeja; dashboard ke login, inkar aur tabdeeliyan | | Har tool, dashboard |
| `webhook_events` | GitHub event ki ID, branch, commit, waqt. Poora payload nahi. 30 din baad khud delete | `delivery_id` | Webhook server |
| `task_memory` | Agents ke notes: kind, text, kis ne, kis commit par | task + seq | start, save_task_memory, report_blocker |
| `agent_runs` | Runner ki darkhwast, manzoori (hash), halat, nateeja. Raw output save nahi hota | Zinda run per task; `slot` | request_run, stop_run, approve-run, runner |
| `runners` | Runner ka heartbeat, har PC ka ek | `_id` (PC ka naam) | runner |
| `teams` | Har task ki ek team: naam aur roles (30 tak), tester ka subtask, review rounds | task | start_team, join_team, submit_review |
| `task_reviews` | Agent reviews: commit, verdict, findings (30 tak), reviewer, `same_session`. Sirf add hoti hai, 60 per task | task + seq | submit_review |
| `lessons` | Project ke sabaq: text, kind, files, words, repeats, status, history | project + number; project + keys | finish, background job, record_lesson, Lessons page |
| `lesson_evidence` | Har sabaq ka saboot: task, source, ref, note, commit, kis agent ne | project + ref | wahi |
| `incident_events` | App ki report, safai ke baad: type, message, stack, environment, release, route, count. Har incident ki 10 nayi, 30 din | project + event_id | Webhook server |
| `incidents` | Ek error: fingerprint, message, frames, state (open/resolved/ignored), ginti, task, purane tasks. Ticket na ho to 90 din baad delete; aise 2000 per project | project + fingerprint | Webhook server, dashboard |
| `incident_states` | Per project: ticket ka lease, roke hue tickets, khulase ka waqt | project | Webhook server |
| `previews` | Chalte aur band previews: commit, ports, links, processes ki pehchan, chhota log. Band hone ke 7 din baad delete | Zinda preview per task; host + slot | Dashboard, preview-server |
| `users` | Dashboard ke users: role, allowed projects, password ka sirf hash | `email` | `npm run dashboard:user`, Users page |
| `dashboard_sessions` | Dashboard ke login (token ka sirf hash), expiry par khud mit-te hain | `token_hash` | Dashboard |

## Status

```
backlog → planning → in_progress → testing → review → merged → completed
                          ↑           ↓
                          └── testing_failed
```

`blocked` aur `cancelled` chalte tasks se. Draft PR wala task `in_progress` rehta hai. Poori list: `src/domain/status.js`.

## Agent memory

- **Sirf add hoti hai.** Entry kabhi badalti ya mit-ti nahi. Nayi entry `supersedes` (us ki jagah) ya `resolves` (masla khatam) se purani ko band karti hai. `next_step` ek waqt mein ek hi hota hai, naya likhne par purana khud band.
- **Kinds:** requirement, decision, architecture, plan, bug, root_cause, fix, pending, blocker, next_step.
- Har entry mein agent, MCP client, session aur task ki branch ka commit. Badli hui files git se aur test results `test_runs` se nikalte hain, memory mein dobara nahi.
- **Hadein:** ek entry 2000 characters (requirements 5000), ek call mein 10, ek task par 200 entries (band karne wali 300 tak). `get_task_context` ka text 20,000 characters tak.
- **Safai:** secrets, email, phone, card/CNIC number, 5 line se bara code aur 200 se lamba be-space data hata diya jata hai. Ye patterns se hota hai: aam jumle mein likha password, naam, pata, customer ki baat ya chhota code **nahi** pakra jata.
- **Handover:** `tasks.client` mein kaam karne wala MCP client. `resume_task` doosre client se chale to `task_events` mein `handover` aur `tasks.agent` naya. Baqi tools se handover nahi hota. GitHub issue mein likha "Assigned agent" nahi badalta.

`test_runs.source`: `project` = project ka apna check, `agent` = agent ki di hui command jo bot ne chalayi, `reported` = agent ne sirf bataya. `reported` ka gate, `tests_verified` aur reports se koi talluq nahi; `test_runs` parhne wala har naya code isay alag rakhe. Ek task par zyada se zyada 200.

## Subtasks aur dependencies

- Subtask poora task hai: apna issue, branch, ticket, PR. Wajah: checks, PR, cleanup aur reports ek task = ek branch = ek PR par chalte hain. Chhote steps parent ki checklist mein.
- `start_task` wala hi code, lease aur duplicate check. Parent `tasks.parent` mein, dependencies `tasks.depends_on` mein.
- Branch base se banti hai, parent ki branch se nahi: parent ka un-merged kaam us mein nahi hota.
- Chakkar (parent apne subtask ka intezar karta hai, is liye subtask us par depend nahi kar sakta) issue banne se pehle ruk jata hai. 5 darjon tak.
- Adhoori dependency par sirf warning (create_subtask, resume_task, get_task_context). `finish_task` nahi rokta.

## v2.12 ke naye fields

- `tasks.team`: Discord card ke liye team ka khulasa. `tasks.lessons_at`: merge ke baad sabaq dekh liye gaye. `tasks.import_key` = `incident:<id>:<round>` jab task error se bana ho.
- `tasks.ci`: `state` (pending/passed/failed/none/unknown), `sha`, `failed[]` {name, url} (10 tak), `missing[]`. Log kabhi save nahi hota.
- `projects.ci_required`: `.taskbot.json` ke `require_ci` ki copy; na ho = band, `[]` = koi bhi CI. `projects.lesson_seq`: aakhri sabaq number.
- `tasks.preview` {state, sha, url}: sirf jab preview chal raha ho. `task_events.type` mein `preview`.
- `audit_logs`: `dashboard:preview.*`, `dashboard:lesson.*` aur `dashboard:incident.*` owner ki tabdeeliyan.

## Kaise mehfooz hai

- **Transaction:** task, uski history aur Discord message ek saath save hote hain.
- **Status badalna:** compare-and-set. Do agents ek saath badlein to ek jeetta hai, doosre ko `STALE_TASK` milta hai.
- **Lease:** start, finish aur Discord bhejna ek waqt mein ek agent karta hai. Agent mar jaye to lease 30-60 second mein khud khatam.
- **Claim:** `tasks.leases.work` = kis session ke paas task hai. 10 minute, session zinda ho to khud barhta hai, band hone par foran khatam. Takeover `task_events` mein `takeover` ke naam se. `projects.claim_seq` do claims ko ek saath had paar karne se rokta hai.
- **Runs:** `awaiting_approval → approved → running → needs_review | failed | stopped | timed_out | interrupted`. Pehle do `stopped` ya `expired` bhi ho sakte hain. `audit_logs` mein `run_approve`, `run_start`, `run_finish`, `run_stop`.
- **Operations:** issue/PR banane se pehle GitHub par dekha jata hai, is liye crash ke baad duplicate nahi banta.
- **Discord retry:** 15s se shuru, har dafa dugna, zyada se zyada 1 ghanta. Jab tak bot chal raha ho worker bhejta hai.
- **Secrets:** webhook URL aur `MONGO_URI` sirf `.env` mein. Test ka output database mein save nahi hota.
- **Webhooks:** event sirf batata hai ke task dekho; bot asli halat GitHub se poochta hai. Is liye late, dobara ya ulti tarteeb wala event nuqsan nahi karta.

**Had:** Discord message bhejne ke foran baad crash ho, ya Discord ka jawab waqt par na aaye, to wahi message (kabhi ticket bhi) dobara ja sakta hai.

## Purane JSON se migration

```
npm run migrate -- "C:\path\to\project"            sirf dikhata hai
npm run migrate -- "C:\path\to\project" --apply    backup + import
```

Dobara chalana safe hai. Asal file nahi mit-ti.
