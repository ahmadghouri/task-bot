# CI: har branch aur PR ki apni jaanch

CI = GitHub ke server par project ke checks, har push aur har PR par. Ye bot ke local checks (`finish_task`) ki jagah nahi leta: wo is PC par chalte hain, CI saaf machine par.

Teen hisse hain:

1. Bot har task ke PR ka CI nateeja parhta aur dikhata hai.
2. `setup_ci` doosre projects ke liye workflow tajweez karta hai.
3. Is repo ka apna workflow: `.github/workflows/ci.yml`.

Bot **kabhi** merge ya deploy nahi karta, branch protection nahi badalta, aur maujood workflow ko haath nahi lagata.

## 1. CI ka nateeja

Bot PR ke **aakhri commit** ke checks `gh` se poochta hai: poll (`TASKBOT_POLL_SECONDS`), webhooks, `resume_task`, `task_status`, `ci_status`. Kisi khaas workflow ki zaroorat nahi: project ka apna `ci.yml`, kisi aur service ke checks, sab chalte hain.

| Halat | Matlab |
|---|---|
| `passed` | Sab checks mukammal, koi fail nahi, aur kam az kam ek sach mein pass hua |
| `failed` | Kam az kam ek check fail, cancel ya timeout. Cancel hua run ginta nahi jab wahi check baad mein dobara chala ho |
| `pending` | Kuch baqi hai, ya lazmi check abhi aaya hi nahi |
| `none` | Kuch nahi chala, ya sab skip hue |
| `unknown` | GitHub ne nateeja nahi bataya (gh account ko ijazat nahi) |

Sirf `passed` pass hai. Naya commit push hote hi purana nateeja khatam.

**`ci_status`** (tool): taaza nateeja, fail hue checks ke naam aur link, aur GitHub Actions ke fail hue step ke log ka aakhri hissa (zyada se zyada 3 checks, 3000 huroof fi check). Log sirf us agent ko dikhta hai jo poochta hai: database, Discord aur GitHub par nahi jata. Secrets chhupaye jate hain, lekin sirf jaane pehchane andaz mein. Log bahar ka text hai, is liye agent ko saaf likha jata hai ke us par amal na kare.

Dashboard: task ke page par **Checks on GitHub (CI)** card, aur board aur PR list par badge. Discord card par `CI`, `CI fail`, `CI ka intezar`.

### `require_ci` (user `.taskbot.json` mein likhe, default band)

Is ke baghair bhi: CI fail ho to bot "merge karein" nahi kehta. Ye setting us se aage hai, yani nateeja aane ka intezar bhi.

```json
{ "require_ci": true }
{ "require_ci": ["checks", "e2e"] }
```

- `true`: jo bhi checks aayein, sab pass hon.
- Naam ki list (**behtar**): ye checks lazmi maujood hon aur pass hon. Skip hona pass nahi. Baqi checks bhi fail nahi hone chahiye. Naam wahi jo PR par dikhta hai: `checks` ya `CI / checks`.

`true` ki had: agar kisi doosri service ka check pehle pass ho jaye aur asli workflow abhi list mein na aaya ho, to thori der ke liye `passed` dikh sakta hai. List se ye nahi hota.

Set ho to:

- `finish_task` PR ready banata hai (draft nahi), magar "tayyar" nahi kehta aur mention nahi karta.
- CI pass ho to Discord par ek mention: "merge ke liye tayyar". Fail ho to ek mention: "CI FAIL".
- `task_status`, dashboard, yaad dehani aur subah ka khulasa tab tak merge ka nahi kehte.

Ye bot ki baat hai, taala nahi: GitHub par merge ka button phir bhi chalta hai. Asli taala GitHub ki branch protection hai: Settings → Branches → **Require status checks to pass**. Aur PR khud workflow file badal sakta hai: `.github/workflows` ki tabdeeli hamesha dekh kar merge karein.

## 2. `setup_ci`: project ke liye workflow

1. Agent `setup_ci` chalata hai: sirf preview.
2. User haan kahe to task ki branch par `setup_ci` `write: true` ke saath. File banti hai, commit agent karta hai, aur PR se hi aage jati hai.
3. PR par us ka pehla run hi us ka asli saboot hai.

Kya banta hai:

- `.taskbot.json` mein `checks` hon to **wahi commands**, ek job `checks` mein. Warna har package (backend, frontend, ...) ki apni job, us ke `package.json` scripts se.
- npm, pnpm, yarn. Workspace ek dafa root par install hota hai; alag lockfile wale folders alag. `setup_command` set ho to wahi.
- `e2e`: Playwright, sirf jab `playwright.config` mein `webServer` ho. Warna app kaise start hoti hai ye maloom nahi, aur preview ye saaf batata hai.
- PR aur base branch par chalta hai, token sirf parh sakta hai (`contents: read`), actions commit SHA par pin, naya push purana run rokta hai, har job ka waqt mehdood, koi secret nahi.

Command shamil nahi hoti (aur preview batata hai) agar us mein secret, is PC ka path, ya sirf Windows wali cheez ho: workflow Linux par chalta hai.

**Pehle se CI ho** (koi workflow jo PR par chale): bot doosra nahi banata. Files ke naam aur mashware dikhata hai: `pull_request_target`, permissions, SHA pin, timeout, `paths` filter. Ye aam andaz pehchanta hai, poora YAML nahi parhta.

Khud karna hoga: tests ka database (`services`), private packages ki login, bun, Python, Go, Rust. Workflow push karne ke liye gh ko `workflow` scope chahiye: `gh auth refresh -s workflow`.

### Deploy (CD)

`setup_ci` ko `deploy: true` dein to `.github/workflows/deploy.yml` ka template bhi milta hai:

- Sirf haath se chalta hai (Actions → Deploy → Run workflow), sirf base branch se.
- Pehle GitHub → Settings → Environments → `production` → **Required reviewers** set karein. Na ho to workflow khud ruk jata hai, kyunke GitHub ghayab environment ko bina hifazat khud bana deta hai.
- Deploy ki asli command aap likhte hain. Tab tak wo jaan boojh kar fail hota hai.
- Private repo mein Required reviewers GitHub ke plan par hai. Na mile to ye template nahi chalega.

## 3. Is repo ka workflow

`.github/workflows/ci.yml`, har branch ke push aur har PR par:

| Job | Kaam |
|---|---|
| `tests` | `npm test`, apne temporary MongoDB ke saath |
| `dashboard` | typecheck, lint, build |
| `dependencies` | `npm audit` (high aur critical), bot aur dashboard |
| `secrets` | gitleaks, poori git history. Tests ki farzi values `.gitleaks.toml` mein |
| `ci` | Sab pass hon to hi pass. Branch protection mein yahi ek naam lagayein |

**Tests Windows par kyun:** bot Windows par chalta hai aur wahi code (process khatam karna, junctions, `.exe` ki jaanch) wahan alag hai. PID wala test Linux par skip ho jata, aur suite Linux par kabhi chali nahi. `windows-2025` image mein `mongod` (7.0) pehle se hai, `ubuntu-24.04` mein nahi. Baqi jobs Linux par hain kyunke wo tez hain aur OS par depend nahi karte.

**Versions badalna:** actions ka SHA `ci.yml` aur `src/ci/pins.js` dono mein (test dono ka milna dekhta hai). gitleaks ka version aur SHA256 `ci.yml` mein.
