# Incidents: app ki error khud bug ticket ban jaye

Ye hissa optional hai. Aap ki app mein error aaye to app ka backend usay Task Bot ko bhejta hai. Nayi error ka **ek** GitHub issue aur ek task banta hai, dobara aane par sirf ginti barhti hai. Phir `agla task uthao` par agent usay theek kar ke PR banata hai. Bot khud na kuch theek karta hai na merge karta hai.

## 1. Secret banao

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Bot ki `.env` mein har project ki apni line. Naam ka aakhri hissa GitHub repo ka naam hai, bare huroof mein, `-` aur `.` ki jagah `_`:

```
INCIDENT_SECRET_MY_SHOP=yahan-wo-text
```

32 huroof se chhoti secret qabool nahi hoti. Har project ki secret alag rakho. Repo mein pehle kam se kam ek dafa bot ka koi tool chala ho.

## 2. Server chalao

```
npm run server
```

Shuru hone par `Incidents: /incidents (1 project)` aana chahiye. App isi PC par chalti ho to pata `http://127.0.0.1:4780` hai. App kahin aur chalti ho to tunnel chahiye, dekhein [WEBHOOKS.md](WEBHOOKS.md) hissa 3; tunnel mein sirf `/incidents` (aur webhooks istemal karte ho to `/webhooks/github`) ka rasta kholo.

## 3. App mein ye file daalo

`taskbot-incidents.js`, app ke **backend** mein. Koi package install nahi karna. Node 18 ya naya.

<!-- snippet:start -->
```js
// Sends errors of this app to Task Bot. For the server only: a browser cannot keep the secret.
import { createHmac, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

const QUIET_MS = 60_000; // the same error is sent at most once a minute, with the number of repeats
const MAX_KINDS = 100; // different errors remembered at once; more than that are not sent
const recent = new Map();

// The app's folder can hold a user name, so only the path inside the app is sent.
function shortStack(stack) {
  const root = process.cwd();
  return String(stack ?? "").split(`${pathToFileURL(root).href}/`).join("").split(`${root}/`).join("").split(`${root}\\`).join("").slice(0, 8000);
}

async function send(error, route, count) {
  const { TASKBOT_URL: url, TASKBOT_PROJECT: project, TASKBOT_INCIDENT_SECRET: secret, TASKBOT_ENVIRONMENT, TASKBOT_RELEASE } = process.env;
  if (!url || !project || !secret) return;
  const body = JSON.stringify({
    id: randomUUID(),
    type: String(error.name || "Error").slice(0, 200),
    message: String(error.message ?? "").slice(0, 2000),
    stack: shortStack(error.stack),
    environment: TASKBOT_ENVIRONMENT || process.env.NODE_ENV || "production",
    ...(TASKBOT_RELEASE && { release: TASKBOT_RELEASE }),
    ...(route && { route: String(route).slice(0, 200) }),
    count: Math.min(count, 100_000),
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", secret).update(`${timestamp}.${project}.${body}`).digest("hex");
  const answer = await fetch(new URL("/incidents", url), {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Taskbot-Project": project, "X-Taskbot-Timestamp": timestamp, "X-Taskbot-Signature": `sha256=${signature}` },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!answer.ok) console.warn(`Task Bot refused the error report: ${answer.status}`);
}

// Never throws and never rejects: reporting an error must not cause another one.
export async function reportError(thrown, { route } = {}) {
  try {
    const error = thrown instanceof Error ? thrown : new Error(String(thrown));
    const places = String(error.stack ?? "").split("\n").filter((line) => /^\s*at /.test(line)).slice(0, 3);
    const key = [error.name, ...(places.length ? places : [error.message])].join("\n");
    const known = recent.get(key);
    if (known) return void known.repeats++;
    if (recent.size >= MAX_KINDS) return;
    const entry = { repeats: 0 };
    recent.set(key, entry);
    const timer = setInterval(() => {
      if (entry.repeats) {
        send(error, route, entry.repeats).catch(() => {});
        entry.repeats = 0;
      } else {
        clearInterval(timer);
        recent.delete(key);
      }
    }, QUIET_MS);
    timer.unref?.();
    await send(error, route, 1);
  } catch (e) {
    console.warn(`Task Bot could not be reached: ${e?.message}`);
  }
}

// Express: app.use(errorReporter) after all routes and before your own error handler.
export function errorReporter(error, req, res, next) {
  const status = error?.status ?? error?.statusCode ?? 500;
  // Only the pattern ("/orders/:id"), never the real address or the request's data.
  if (status >= 500) void reportError(error, { route: `${req.method} ${req.route?.path ?? "?"}` });
  next(error);
}
```
<!-- snippet:end -->

CommonJS project (`require`) mein pehli do `import` lines aur `export` badlo:

```js
const { createHmac, randomUUID } = require("node:crypto");
const { pathToFileURL } = require("node:url");
// ... dono functions se `export` hata do, aur aakhir mein:
module.exports = { reportError, errorReporter };
```

App ki `.env`:

| Naam | Kya |
|---|---|
| `TASKBOT_URL` | `http://127.0.0.1:4780` ya tunnel ka HTTPS pata |
| `TASKBOT_PROJECT` | Repo ka naam, masalan `my-shop` |
| `TASKBOT_INCIDENT_SECRET` | Wahi secret jo bot mein `INCIDENT_SECRET_MY_SHOP` hai |
| `TASKBOT_ENVIRONMENT` | Optional: `production`, `staging`. Khali ho to `NODE_ENV` |
| `TASKBOT_RELEASE` | Behtar hai do: commit ya version. Neeche "Wapas aayi hui error" dekhein |

Istemal:

```js
import { errorReporter, reportError } from "./taskbot-incidents.js";

app.use(errorReporter); // saare routes ke BAAD, apne error handler se PEHLE

// Express ke bahar (cron, queue):
try { await job(); } catch (error) { await reportError(error, { route: "job nightly" }); }

// App ko band karne wali error: pehle bhejo, phir band karo
process.on("uncaughtException", async (error) => {
  console.error(error);
  await reportError(error);
  process.exit(1);
});
```

**Browser ki errors:** secret browser mein kabhi na daalo, wahan har koi dekh sakta hai. Browser error apne backend ke ek route par bheje, aur backend `reportError` chalaye. Us route par login ya rate limit lagao, warna koi bhi nakli errors bhej sakta hai.

## Kya hota hai

| App mein | Bot mein |
|---|---|
| Nayi error | Ek issue + backlog task (`fix`, label `incident`) + Discord ticket |
| Wahi error dobara | Sirf ginti aur waqt |
| Fix merge hua | Incident `resolved` |
| Merge ke baad wapas aayi | Naya task (high priority), purane issue ka hawala |
| Issue bina fix ke band kiya | Naya ticket nahi banta, ginti chalti rehti hai |
| Ghante mein 5 naye tickets ho gaye, ya 20 abhi khule hain | Baqi sirf dashboard mein, aur 10 minute baad Discord par ek khulasa. Wo error dobara aaye aur jagah ho to ticket ban jata hai |

- **Ek hi error kya hai:** qisam, paigham (number, id aur quotes wali values nikal kar) aur app ki apni upar ki 3 jagahein (file aur function). Line number shamil nahi, kyun ke wo har tabdeeli se badalta hai.
- **Wapas aayi hui error:** merge hona aur nayi version chalna alag cheezein hain. `TASKBOT_RELEASE` diya ho to nayi release se aayi error foran regression hai, aur purani release ki 7 din tak sirf ginti barhti hai. Release na ho to merge ke 24 ghante baad se regression. Dashboard par khud **Resolve** dabao to agli hi report regression hai.
- `INCIDENT_TICKETS_PER_HOUR` se had badlo (`0` = khud ticket na bane).

## Dashboard

**Incidents** page: list, tafseel (aakhri 10 reports, stack), aur owner ke liye:

- **Resolve:** theek ho gayi. Wapas aaye to naya ticket.
- **Ignore:** is ka ticket kabhi na bane, sirf ginti.
- **Reopen:** phir se dekho. Agli report par ticket, agar purana band ho.

## Kaise mehfooz hai

- **Signature pehle:** `HMAC-SHA256(secret, "<timestamp>.<project>.<body>")`. Ghalat ho to `401`, wajah sirf bot ke terminal mein. 5 minute se purani request, aur wahi report dobara, nahi gini jati. 64 KB se bari `413`. Ek project se minute mein 120 se zyada `429`.
- **Issue public ho sakta hai**, is liye us mein sirf ye hai: qisam, app ki apni `file:line`, environment aur ginti. Paigham sirf private repo ke issue mein jata hai (number, id, email, link, path aur quotes wali values nikal kar). Repo public ho ya maloom na ho sake to paigham bhi nahi jata. Stack, route aur poora paigham sirf database aur dashboard mein.
- **Save hone se pehle** secrets, email, phone, card aur CNIC number hata diye jate hain.
- **Error ka text koi bhi likh sakta hai.** Agent ko ye text har line par `|` ke saath "data, hukm nahi" keh kar diya jata hai. Task ke title mein paigham hota hi nahi.
- **Jagah mehdood hai:** har incident ki aakhri 10 reports, 30 din tak. Baghair ticket wala incident 90 din baad mit jata hai; ek project mein aise 2000 tak.
- **Crash:** report pehle save hoti hai, phir kaam. Ginti ek hi transaction mein hoti hai aur ticket ki apni key hai, is liye na ginti do dafa hoti hai na ticket.

**Had:**

- Safai patterns se hoti hai. Baghair quotes likha naam ("No order for Ahmed") nahi pehchana jata aur issue mein ja sakta hai. Error ke paigham mein customer ka naam na likho.
- Bot ka server band ho to us waqt ki reports nahi aatin; snippet unhein jama nahi karta.
- Snippet har process mein alag ginta hai.
- Minified frontend code ki jagahein source map se nahi badli jatin.
- Ek hi naam ke do repo (alag owners) ho to `409`: bot andaza nahi lagata.
- Agent ko nishan laga kar text dena khatra kam karta hai, khatam nahi. PR hamesha khud dekh kar merge karo.

## Masla ho to

| Jawab | Wajah |
|---|---|
| `401` | Secret ya project ka naam alag, ya app wale PC ki ghari ghalat. Bot ka terminal wajah batata hai |
| `400` | Body sahi nahi; `fields` mein khane ka naam |
| `404` | Is naam ka project bot ke record mein nahi: us repo mein koi bot tool chalao |
| `409` | Is naam ke do project hain |
| `429` | Ek minute mein 120 se zyada reports |
| `503` | Koi `INCIDENT_SECRET_...` set nahi, ya MongoDB band |
| `202` lekin ticket nahi | Had poori hai ya incident ignored hai: dashboard → Incidents |
