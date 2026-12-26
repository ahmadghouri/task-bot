# Dashboard

Browser mein tasks, checks, PRs, reports aur users dekhne ke liye. Ye alag process hai: na chalayein to baqi Task Bot par koi asar nahi. Webhook server (jo internet par khul sakta hai) se bhi bilkul alag hai, alag port par.

## 1. Pehla owner

MongoDB chal raha ho. Task Bot ke folder mein:

```
npm run dashboard:user -- aap@example.com --role owner
```

Password do dafa poocha jata hai aur likhte waqt nazar nahi aata. Kam se kam 12 huroof. Koi default password nahi hai, aur browser mein naya account banane ka page bhi nahi hai.

Password command ke andar **na** likhein: wo terminal ki history mein reh jata hai, is liye bot usay qabool nahi karta. Script se dena ho to stdin se dein (pehli line password hai).

## 2. Build

```
npm run dashboard:build
```

Browser wala hissa `dashboard/` folder mein hai aur us ki build `dashboard/dist` mein aati hai. Build na ho to server chalta hai, lekin browser mein sirf "build nahi hua" likha aata hai. Nayi build ke baad server dobara chalane ki zarurat nahi, page refresh karein.

## 3. Chalana

```
npm run dashboard
```

Phir browser mein `http://127.0.0.1:4781`. Band karne ke liye `Ctrl+C`.

## Users aur roles

| Role | Kya dekh sakta hai |
|---|---|
| `viewer` | Sirf un projects ka data jo owner ne diye |
| `member` | Abhi viewer jitna hi. Aage ke kaam ke liye rakha hai |
| `owner` | Sab projects, plus Lessons, Users, Audit log, Discord and settings aur webhook errors |

- Naya user: `npm run dashboard:user -- email@example.com --role viewer`. Phir owner **Users** page se us ke projects chune. Tab tak usay kuch nazar nahi aata.
- Password bhool gaye: wahi command baghair `--role`. Us user ke sab purane login khatam ho jate hain.
- User band karna ya role badalna: **Users** page. Agli hi request par asar hota hai. Aakhri owner ko na band kar sakte hain na us ka role badal sakte hain.

## Discord channels

**Discord and settings** page par owner har project ka Discord webhook add, change ya remove kar sakta hai. URL `.env` mein save hoti hai aur dobara nahi dikhti. Project ka apna webhook na ho to **Common channel** use hota hai. Chalte tasks ke ticket purane channel mein rehte hain, is liye pehle unhein khatam karein.

## Settings (`.env`)

| Naam | Kya |
|---|---|
| `DASHBOARD_PORT` | Khali ho to 4781 |
| `DASHBOARD_HOST` | Khali ho to `127.0.0.1`, yani sirf yahi PC |
| `DASHBOARD_ALLOW_REMOTE`, `DASHBOARD_ORIGIN` | Doosre PC se kholne ke liye, neeche dekhein |

**Doosre PC se:** behtar hai na kholein. Zarurat ho to aage HTTPS wala proxy lagayein jo asal `Host` header aage bheje, aur dono likhein: `DASHBOARD_ALLOW_REMOTE=true` aur `DASHBOARD_ORIGIN=https://dashboard.example.com`. Sirf `http` ka pata qabool nahi hota, kyun ke password network par khula jata. Webhook wale tunnel ko is port par kabhi na lagayein.

## Hifazat

- **Password:** scrypt se hash hota hai. Asal password kahin save nahi hota.
- **Login:** 12 ghante. Database mein token ka sirf hash hai. Cookie `HttpOnly` aur `SameSite=Strict` hai.
- **Ghalat koshishein:** 5 minute mein ek email par 5, aur ek pate (IP) se 20. Phir intezar; block khud khatam hota hai. Jis browser se aap pehle login kar chuke hain us ki ginti alag hai, is liye koi aur ghalat password daal kar aap ko bahar nahi rakh sakta.
- **Ek hi jawab:** ghalat email, ghalat password aur band user, teeno ka paigham ek jaisa hai.
- **Doosri websites:** har request ka `Host`, aur har tabdeeli ka `Origin` aur CSRF token check hota hai.
- **Page ke scripts:** browser sirf build ki apni script files chalata hai, page ke andar likhi (inline) script nahi. Inline styles ki ijazat hai, kyun ke shadcn/ui ke charts, dialogs aur toasts chalte waqt khud `<style>` lagate hain.
- **Records:** login, inkar aur tabdeeliyan `audit_logs` mein, `dashboard:<user id>` ke naam se. Jo email login mein likha gaya wo save nahi hota. Ek hi inkar baar baar ho to minute mein ek dafa likha jata hai (ghalat password har dafa).

**Had:**

- Isi PC par chalne wale doosre programs mehfooz deewar ke andar hain: jo `.env` ya MongoDB parh sakta hai wo yahan ka data bhi parh sakta hai. Browser cookies ko port ke hisaab se alag nahi karta, is liye `127.0.0.1` par koi aur anjaan web server na kholein.
- Koi musalsal ghalat password bheje aur aap **naye** browser se login karein to intezar karna par sakta hai. Us waqt pehle wala browser istemal karein, ya dashboard dobara chalayein (ginti memory mein hai).
- Naye password ke baad har browser ki "pehle login kiya tha" wali pehchan bhi khatam ho jati hai.
- Proxy ke peechhe sab log ek hi IP lagte hain, is liye 20 ki had sab ki milli juli hai.
- Two-factor login nahi hai.

## Phone se kholna

[Tailscale](https://tailscale.com/download) aap ke apne devices ke beech private rasta banata hai. Dashboard internet par nahi khulta: sirf wo phone dekh sakta hai jo aap ke Tailscale account mein login ho, aur phir dashboard ka password bhi chahiye.

1. PC aur phone dono par Tailscale install karein, **ek hi account** se login karein.
2. task-bot folder mein `npm run phone`. Ye bata deta hai agar kuch baqi ho (e.g. HTTPS on karna).
3. Dashboard dobara chalayein, phir phone par wo pata kholein jo command ne dikhaya.

Band karna: `npm run phone -- --off`. PC par `http://127.0.0.1:4781` pehle ki tarah chalta rehta hai. Tailscale ka `funnel` istemal na karein: wo dashboard ko poore internet par khol deta hai.

## Demo data

Dashboard dekhne ke liye khali, alag database mein nakli data (PowerShell):

```
$env:MONGO_URI = "mongodb://127.0.0.1:27017/taskbot_demo"
npm run dashboard:seed
npm run dashboard
```

Database ke naam mein `demo` ya `test` hona zaroori hai. `taskbot` ya koi bhi database jis mein pehle se kuch ho, seed usay haath nahi lagata. Teen users bante hain aur un ka password sirf ek dafa dikhta hai. Asal database par wapas jane ke liye terminal band kar dein.

## Masla ho to

| Paigham | Hal |
|---|---|
| `Port 4781 pehle se istemal mein hai` | `DASHBOARD_PORT` badlein, ya purana dashboard band karein |
| `Is pate se dashboard nahi khulta` | `http://127.0.0.1:4781` kholein, koi aur naam nahi |
| `Page purana ho gaya` | Page refresh karein |
| `Bohat zyada koshishein` | Likhe hue second intezar karein |
| `Server mein masla aaya` | Tafseel us terminal mein hai jahan dashboard chal raha hai |
| `MongoDB se kaam nahi ho saka` | MongoDB chalayein, `MONGO_URI` check karein |
