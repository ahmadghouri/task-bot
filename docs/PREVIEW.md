# Preview

PR merge karne se pehle us ka app khud chala kar dekhne ke liye: dashboard par ek button, phir ek link. Ye **default mein band** hai. Jis project ki `.taskbot.json` mein `preview` nahi, wahan kuch nahi chalta.

## Pehle ye parh lo

**Preview branch ka code aap ke PC par, aap ke Windows user se chalata hai.** Ye wahi khatra hai jo us branch par khud `npm run dev` chalane mein hai. Ye sandbox nahi hai. Jis code par bharosa nahi (e.g. kisi anjaan ka PR), us ka preview na chalayein.

| Is se bachata hai | Kaise |
|---|---|
| Bot ke secrets app ko mil jana | App ko sirf chand system variables, aap ki test values aur ports milte hain. Bot ki `.env`, `MONGO_URI`, Discord, GitHub token nahi. `env_file` mein bot ki apni secret value ho to preview shuru nahi hota |
| Asli `.env` / asli database | Sirf task ke apne worktree mein chalta hai, main folder mein kabhi nahi |
| Agent ka chupke se command badalna | Settings sirf **main folder** ki `.taskbot.json` se li jati hain, branch wali se nahi. Start se pehle poore commands nazar aate hain, aur wahi chalte hain jo aap ne dekhe. Pichli dafa se badle hon to warning aati hai |
| Network par khul jana | Link `127.0.0.1` par hai. Node servers jo pata nahi batate unhein bhi `127.0.0.1` milta hai. Start par check hota hai ke service network se to nahi khulti; khule to band |
| Preview ka dashboard ke login tak pohanchna | Preview ka host naam alag hai, aur dashboard ki cookies us tak nahi jaane di jatin |
| Bhoole hue processes | Waqt ki had, aur dashboard ya PC crash ho to safai |

| Is se **nahi** bachata |
|---|
| Branch ka code aap ki files, SSH keys, browser data, `gh` login parh ya badal sakta hai, aur internet use kar sakta hai: wo aap hi ke user se chalta hai |
| Aisa code jaan boojh kar in rokon se nikal sakta hai: koi aur port network par kholna, process ko alag karna, MongoDB se seedha jurna agar us par password nahi |
| Jo `.env` aap ne khud worktree mein rakhi, app usay parh lega. Us mein sirf test values rakhein |
| Phone wala link aap ke **poore** Tailscale network ko khulta hai, password ke baghair. Network kisi aur ke saath share hai to wo bhi khol sakta hai |
| Phone par dashboard aur preview ka host naam ek hota hai (port alag). Preview ka page wahan aisi cookie rakh sakta hai jis se dashboard dobara login maange; aap ka login parh nahi sakta |
| Public link jis ke paas ho, wo app khol sakta hai |

Pakki deewar chahiye to alag Windows user ya virtual machine istemal karein.

## Setup

Project ke main folder ki `.taskbot.json` mein, sirf aap khud (agent ko hook rokta hai):

```json
{
  "preview": {
    "setup": "pnpm install --frozen-lockfile",
    "services": [
      { "name": "backend", "command": "pnpm --filter backend dev", "path": "/api", "ready": "/api/health" },
      { "name": "frontend", "command": "pnpm --filter frontend exec vite --port ${PORT} --strictPort", "env": { "VITE_API_URL": "/api" } }
    ],
    "env_file": "C:\\path\\to\\preview-test.env"
  }
}
```

Ek hi app ho to ek service kaafi hai: `{ "services": [{ "name": "web", "command": "npm run dev" }] }`

| Setting | Matlab |
|---|---|
| `services` | 1 se 4. Sab ek saath chalte hain |
| `name` | Chhote huroof, hindse, `_` |
| `command` | App chalane wali command. App ko `${PORT}` wala port istemal karna **lazmi** hai |
| `cwd` | Project ke andar folder. Khali ho to project ka root |
| `path` | Is se shuru hone wali requests is service ko jati hain, pata waisa ka waisa. Thek ek service baghair `path` ke ho: baqi sab us ko jata hai |
| `ready` | Is pate par 2xx/3xx aaye to service tayyar. Na likhein to `/` par 500 se kam koi bhi jawab |
| `env` | Is service ki apni values |
| `setup` | Services se pehle ek dafa, max 10 minute. Naye worktree mein `node_modules` nahi hota |
| `env_file` | Test values (`NAAM=value`). Poora path, ya project folder se. Repo mein commit na karein |
| `ready_seconds` | 5 se 600, default 120 |
| `idle_minutes` | Itni dair koi na kholay to band. 5 se 240, default 30 |
| `max_minutes` | Zyada se zyada. 10 se 720, default 240 |
| `allow_public` | `true` ho to start par public link ka option aata hai. Default `false` |

**App ko kya milta hai:** `PORT`, `HOST=127.0.0.1`, `CI=true`, `PREVIEW_ORIGIN`, aur har service ke liye `PREVIEW_PORT_<NAME>` aur `PREVIEW_URL_<NAME>`. `command` aur `env` mein `${PORT}` aur `${PREVIEW_...}` bhar diye jate hain, Windows par bhi.

**Frontend aur API ek hi pate par:** frontend API ko `/api` jaise chhote pate se bulaye, `http://localhost:4000` se nahi. Tab link phone par bhi chalta hai, kyun ke phone ka `localhost` aap ka PC nahi.

`.env` (task-bot) mein ek setting: `PREVIEW_PORT`, pehla port. Khali ho to 4791 (teen previews: 4791, 4792, 4793).

## Istemal

Dashboard ka owner, task ke page ya **Issues and pull requests** se:

1. **Preview** dekhein: commit aur poore commands likhe hote hain.
2. **Start preview**. Pehli dafa `setup` mein waqt lagta hai.
3. **Open preview**. Local link `http://<project>-<task>.localhost:4791` jaisa hota hai (Chrome, Edge, Firefox). Safari `.localhost` nahi kholta ho sakta hai.
4. **Stop**, ya khud band hone dein.

Shart: task `start_task` se `worktree: true` ke saath bana ho, aur sab changes commit hon. Preview ek maloom commit ka hota hai. Is dauran agent kaam jari rakhe to page batata hai ke code badal chuka hai.

Khud band hota hai: PR merge/close ya task khatam (GitHub se khabar aane par, aam taur par 2 minute), istemal na ho, waqt poora, app crash, dashboard band.

Ek PC par ek waqt mein **3** previews, ek task ka ek.

## Phone se

Pehle `npm run phone` wala setup ([DASHBOARD.md](DASHBOARD.md#phone-se-kholna)). Phir start karte waqt **Also on my phone**. Link `https://<pc>.ts.net:4791` jaisa hota hai aur Discord card par bhi aata hai. Band hone par Tailscale ka ye port khud hat jata hai. Us port par aap ki apni koi Tailscale setting ho to bot usay nahi chherta. `funnel` kabhi istemal nahi hota.

## Public link

Sirf tab jab `allow_public: true` ho **aur** start par **Public link** chunein. `cloudflared` pehle se install ho. Link internet par sab ke liye khula hai, password nahi, aur PR par comment mein likha jata hai (public repo ho to sab ko nazar aata hai). Sirf test data ke saath. Local aur Tailscale link PR par kabhi nahi likhe jate, kyun ke wo doosron se khulte hi nahi.

## Andar kaise chalta hai

- **Alag process:** dashboard zarurat par `preview-server.js` chalata hai. Branch ke app ka traffic aur output us process mein rehta hai jahan login nahi, aur us ka masla dashboard ko nahi girata. Dashboard kisi bhi tarah band ho to ye process sab previews band kar ke khud band hota hai.
- **Launcher:** har command `src/preview/launch.js` ke zariye chalti hai. PID save hone se pehle kuch nahi chalta, aur supervisor mar jaye to launcher khud apni command band karta hai.
- **Crash ke baad:** dashboard dobara khulte hi baqi processes dhoonde jate hain. Sirf wo band hota hai jis ka PID, start ka waqt aur program teeno milte hon. Yaqeen na ho to kuch band nahi hota, page **Needs your help** likhta hai aur PID batata hai. Aap Task Manager se band karein, record khud saaf ho jata hai.
- **Gateway:** har preview ka ek port, jo service chunta hai, WebSocket (hot reload) chalata hai aur bataata hai ke aakhri istemal kab hua. Sirf khuli WebSocket "istemal" nahi ginti.
- **Log:** har service ke aakhri 4000 huroof, secrets nikal kar. Band previews ka record 7 din.

## Masla ho to

| Paigham | Hal |
|---|---|
| `The app did not answer in time` | Command `${PORT}` istemal kare. Vite ko `--port ${PORT} --strictPort` dein. Bara app ho to `ready_seconds` barhayein |
| `The app stopped by itself` | Neeche log dekhein. Aksar `env_file` mein koi value kam hoti hai |
| `The app was open to your whole network` | Command mein host `127.0.0.1` karein (Python, Java waghaira khud nahi badalte) |
| `This task has no folder of its own` | Agent se kahein: `start_task` ko `worktree: true` de |
| `Too many previews` | Koi ek band karein |
| `Another program uses the port` | `PREVIEW_PORT` badlein |
| Page khulta hai, data nahi aata | Frontend `localhost` wala API pata istemal kar raha hai. Upar "ek hi pate par" dekhein |
