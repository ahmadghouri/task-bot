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
| `test_runs` | Check, command, exit code, waqt, commit, pass/fail ginti | | finish, run_task_checks |
| `agent_sessions` | Kaunsa agent, aakhri baar kab | | Har tool |
| `audit_logs` | Har tool call ka nateeja | | Har tool |
| `webhook_events` | GitHub event ki ID, branch, commit, waqt. Poora payload nahi. 30 din baad khud delete | `delivery_id` | Webhook server |
| `task_memory` | | | Phase 5 |
| `users` | | `email` | Phase 6 |

## Status

```
backlog → planning → in_progress → testing → review → merged → completed
                          ↑           ↓
                          └── testing_failed
```

`blocked` aur `cancelled` chalte tasks se. Draft PR wala task `in_progress` rehta hai. Poori list: `src/domain/status.js`.

## Kaise mehfooz hai

- **Transaction:** task, uski history aur Discord message ek saath save hote hain.
- **Status badalna:** compare-and-set. Do agents ek saath badlein to ek jeetta hai, doosre ko `STALE_TASK` milta hai.
- **Lease:** start, finish aur Discord bhejna ek waqt mein ek agent karta hai. Agent mar jaye to lease 30-60 second mein khud khatam.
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
