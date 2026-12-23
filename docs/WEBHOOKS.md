# GitHub Webhooks aur Live Ticket

Ye hissa optional hai. Is ke baghair bhi bot chalta hai: merge, review aur CI ka pata tab lagta hai jab koi bot tool chale (`task_status` waghaira). Webhook ke saath foran lagta hai, chahe koi agent khula na ho.

## 1. Secret banao

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Jo text aaye usay `.env` mein daalo:

```
GITHUB_WEBHOOK_SECRET=yahan-wo-text
```

Ye secret kisi ko na do aur commit na karo. Secret khali ho to server webhooks qabool hi nahi karta.

## 2. Server chalao

```
npm run server
```

| Setting (`.env`) | Default | Kya |
|---|---|---|
| `GITHUB_WEBHOOK_SECRET` | khali (webhooks band) | GitHub wala secret |
| `HOST` | `127.0.0.1` | Sirf isi PC se khulta hai. Aam tor par na badlo |
| `PORT` | `4780` | |

Dekhne ke liye: `http://127.0.0.1:4780/health` par `{"ok":true}` aana chahiye. `false` ka matlab hai MongoDB se connection nahi.

Is terminal ko khula rakho. Band karna ho to Ctrl+C. `gh auth login` usi Windows user ka hona chahiye, kyun ke server GitHub se halat `gh` ke zariye poochta hai.

## 3. Server ko internet se jorna

GitHub aap ke PC tak khud nahi pohanch sakta, is liye beech mein ek "tunnel" chahiye jo public HTTPS address de. Kaunsa tunnel lena hai ye **aap ka faisla** hai, bot khud koi tunnel nahi kholta. Masalan Cloudflare ka `cloudflared`:

```
cloudflared tunnel --url http://127.0.0.1:4780
```

Ye `https://kuch-naam.trycloudflare.com` jaisa address deta hai. Yaad rahe:

- Is muft wale address ka naam har dafa badalta hai, phir GitHub mein URL bhi badalna parta hai. Pakka address chahiye to named tunnel banao.
- Tunnel se server internet par aa jata hai. Webhook baghair sahi signature ke kuch nahi karta, lekin kaam khatam ho to tunnel band kar do.
- Ho sake to tunnel mein sirf `/webhooks/github` ka rasta kholo.

## 4. GitHub repo mein webhook banao

Repo → **Settings** → **Webhooks** → **Add webhook**

| Khana | Kya daalna hai |
|---|---|
| Payload URL | `https://aap-ka-address/webhooks/github` |
| Content type | `application/json` (zaroori) |
| Secret | wahi jo `.env` mein hai |
| SSL verification | Enable |

**Let me select individual events** chuno aur sirf ye tick karo:

- Pull requests
- Pull request reviews
- Issues
- Check runs
- Check suites

"Pushes" ka tick hata do. Save karo. **Recent Deliveries** mein pehli delivery (`ping`) par `202` aana chahiye.

Har repo ka apna webhook banta hai. Repo mein pehle kam se kam ek dafa bot ka koi tool chala ho, warna us ke events chhor diye jate hain.

## Kaunse event par kya hota hai

| GitHub par | Bot mein |
|---|---|
| PR merge | Task `merged`, issue band ho to `completed`. Discord par ek hi dafa elaan |
| PR bina merge band | Task `cancelled` |
| PR draft / ready | Task `in_progress` / `review` |
| PR haath se khola | Task ke saath jor diya jata hai |
| Naya push | CI dobara `pending` |
| Review | `approved`, `changes_requested` ya kuch nahi |
| Checks mukammal | CI `passed`, `failed` ya `pending`, sirf aakhri commit ka |
| Issue band, PR nahi bana | Task `cancelled`, Discord par note |
| Issue band, PR khula hai | Task chalta rehta hai, sirf note |
| Cancelled task ka PR ya issue dobara khula | Sirf note |

**Dobara kholne par kaam khud shuru nahi hota.** Is dauran koi doosra agent wahi issue ya branch le chuka ho sakta hai. Kaam jari rakhna ho to agent se kaho: `resume_task` us branch ke saath, `reopen: true`. Mukammal task ka issue dobara khule to task mukammal hi rehta hai, naya task banao.

## Live ticket

Discord par task ka pehla card khud badalta rehta hai: status, checklist ke ticks, tests, PR, review, CI, waqt. Progress ke alag messages pehle ki tarah thread mein aate hain.

- Discord band ho to card ka sirf aakhri haal baad mein jata hai, purane updates jama nahi hote.
- Card delete kar do to bot dobara nahi banata. Baqi messages chalte rehte hain.
- Is feature se pehle ke tasks ka card nahi badalta, un ke messages pehle jaise hain.
- Thread archive ho chuka ho to card agle message ke saath badalta hai.

## Kaise mehfooz hai

- Har request ka signature pehle check hota hai. Ghalat ho to `401`, wajah nahi batayi jati. 2 MB se bari request `413`.
- Event sirf ishara hai ke "is task ko dekho". Asal halat har dafa GitHub se poochi jati hai, is liye purana, dobara aaya hua ya ulti tarteeb wala event kuch kharab nahi kar sakta.
- Database mein sirf id, qisam, repo, branch, commit, PR/issue number aur waqt save hota hai. GitHub ka poora data nahi. Nipte hue events 30 din baad khud mit jate hain.
- GitHub jawab na de to event 15 second se 1 ghante tak ke waqfe se dobara try hota hai (20 dafa). Server crash ho to agli dafa wahin se.

## Masla ho to

| Nazar aaye | Wajah |
|---|---|
| `401` | Secret alag hai |
| `400` | Content type `application/json` nahi |
| `503` | Secret set nahi, ya MongoDB band |
| `202` lekin kuch nahi hota | Repo ya branch bot ke record mein nahi, ya wo event kaam ka nahi |
| Timeout / connection error | Server ya tunnel band |

**Had:** server ya tunnel band ho to GitHub event khud dobara nahi bhejta. 3 din ke andar Recent Deliveries → **Redeliver** daba do, ya koi bhi bot tool chalao: khule PRs ki halat wahin theek ho jati hai. Repo ka naam badle to webhook tab tak kaam nahi karega jab tak clone ka `origin` bhi naya na ho. SSH ka apna naam (`git@github-work:...`) use karne wale clone ke webhooks bhi nahi pehchane jate; `origin` mein `github.com` likhein.
