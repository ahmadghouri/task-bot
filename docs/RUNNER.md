# Local Runner

Runner aap ke PC par ek alag program hai jo aap ki manzoori se Claude Code ko ek task par kaam karne deta hai. Ye **default mein band** hai, aur bot ke baqi sab kaam is ke baghair chalte hain.

## Pehle ye parh lo

**Ye abhi sabit nahi hua ke agent apne worktree ke bahar ki files nahi parh sakta.** Agar parh sake to `.env`, SSH keys ya koi aur private file AI provider tak ja sakti hai. Is liye runner tab tak kuch nahi chalata jab tak aap khud jaanch kar `runner.config.json` mein `confinementVerified: true` na likho. Ye line likhne se koi hifazat nahi banti: ye sirf aap ka bayan hai ke aap ne dekh liya hai aur khatra qabool hai.

Doosri baat: runner, agent aur aap sab ek hi Windows user se chalte hain. Manzoori ka tareeqa ghalti aur agent ke aam rawaiye ko rokta hai. Jaan boojh kar nuqsan karne wala program usi user se database ya config badal sakta hai. Pakki deewar ke liye alag Windows user ya virtual machine chahiye.

## Runner kya karta hai, kya nahi

| Karta hai | Nahi karta |
|---|---|
| Ek waqt mein ek task, us ke apne worktree mein | Main folder mein kaam |
| Files parhna, dhoondna, badalna | Commands, web, MCP |
| Zyada se zyada 30 minute | Commit, push, PR, tests |
| Aakhir mein badli hui files ki list | Fail hone par khud dobara koshish |

Koi agent, webhook ya Discord command run manzoor nahi kar sakta. Wo sirf darkhwast de sakte hain (`request_run`, sirf MCP se).

## Setup

task-bot folder mein `runner.config.json` banao (ye git mein nahi jati):

```json
{
  "enabled": true,
  "confinementVerified": false,
  "maxCostUsd": 0,
  "maxMinutes": 30,
  "projects": [{ "key": "github.com/owner/repo", "path": "C:\\path\\to\\repo" }],
  "claude": { "command": "C:\\path\\to\\claude.exe", "args": [] }
}
```

| Setting | Matlab |
|---|---|
| `enabled` | `true` na ho to runner band |
| `confinementVerified` | Upar wali baat. Sirf aap badlo |
| `maxCostUsd` | Ek run ki had, dollar mein. **Koi default nahi**: aap khud 0 se bari raqam likho warna runner nahi chalta. Ye Claude Code ke apne andaze par rukta hai, asal bill mukhtalif ho sakta hai |
| `maxMinutes` | 1 se 30 |
| `projects` | Sirf in projects par. `path` = project ka main folder |
| `claude.command` | `claude.exe` ka poora path. Purana Claude Code ho to runner khud mana kar deta hai: `claude update` chalao |

## Ek run, shuru se aakhir tak

1. Task `start_task` se `worktree: true` ke saath shuru ho, aur us folder ke sab changes commit hon.
2. Agent se kaho: "is task ke liye request_run karo". Wo run ka number dega. Agar task us agent ne claim kiya hua hai to wo `release_task` kare, warna runner intezar karega.
3. Ek terminal mein runner chalao aur khula rakho:
   ```
   npm run runner
   ```
4. Doosre terminal mein manzoori do:
   ```
   npm run approve-run -- <run number>
   ```
   Ye folder, program, had aur agent ko jane wala **poora text** dikhata hai. Sab parho, phir jo code nazar aaye wo likho.
5. Khatam hone par `run_status` us run ki badli hui files dikhata hai. Aap khud dekho, tests chalao, commit karo, phir `finish_task`.

Manzoori **ek dafa** ke liye hai aur 30 minute mein khatam ho jati hai. Darkhwast 24 ghante rehti hai. Manzoori ke baad task, commit, folder, had, program ya text mein kuch bhi badla to manzoori khatam, nayi darkhwast chahiye.

## Rokna

Rokna hamesha ho sakta hai, is ke liye na manzoori chahiye na config. Koi bhi tareeqa:

- Runner wale terminal mein **Ctrl+C**
- `npm run runner -- --stop` (sab runs)
- Kisi agent se kaho: "stop_run chalao"
- `runner.config.json` mein `enabled: false`

Aadha kiya hua kaam worktree mein reh jata hai, mitta nahi.

## Nateeja dekhte waqt

| Halat | Matlab |
|---|---|
| `awaiting_approval` / `approved` | Aap ki manzoori / runner ka intezar |
| `needs_review` | Agent ne kaam khatam kiya. Is ka matlab ye **nahi** ke kaam sahi hai |
| `failed` | Agent ya runner mein masla. Wajah saath likhi hoti hai |
| `timed_out` / `stopped` | Waqt khatam / roka gaya |
| `interrupted` | Runner, database ya PC darmiyan mein band hua |
| `expired` | Waqt par manzoor ya shuru nahi hua, ya kuch badal gaya |

- **Khas nazar**: `package.json`, `.github/`, `.husky/`, `.claude/`, `.mcp.json` jaisi files code khud chala sakti hain. Inhein parhe baghair `npm install`, tests ya Claude Code us folder mein na chalao.
- **git status mein nazar nahi aatin**: ye ignored files hain jo agent ne badli. Commit mein nahi ayengi, lekin PC par asar kar sakti hain.
- **`.git` file badli**: us folder mein koi git command na chalao jab tak khud na dekh lo.
- Agent ka bayan us ke apne alfaaz hain, tasdeeq shuda nahi.

## Crash ke baad

Runner dobara chalao, ya `stop_run`. Bot purane process ko tabhi band karta hai jab PID, start time aur program teeno mil jayein. Run khud dobara shuru nahi hota.

Agar pata na chale ke process band hua ya nahi, to run ruka rehta hai aur koi naya run nahi chalta. Task Manager mein dekho, phir:

```
npm run approve-run -- <run number> --clear
```

Ye bhi sirf aap ke terminal mein chalta hai.
