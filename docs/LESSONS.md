# Lessons

Bot har project ke purane tasks se seekhta hai aur agle task par agent ko wahi chand baatein dikhata hai jo us task se milti hain. Koi setup nahi. Koi AI call nahi: sab kuch saaf, tay-shuda rules se hota hai, is liye ek hi halat mein hamesha ek hi nateeja.

## Sabaq kahan se aate hain

Sirf us se jo kisi task mein waqai hua. Bot khud se koi sabaq nahi banata.

| Kism | Saboot | Kab nahi |
|---|---|---|
| `check` | Project ka apna check fail hua, phir **wahi command** pass hui. Sabaq mein sirf wo jo record mein hai: check, command, kis folder ka kaam beech mein hua | Agent ki apni command, `report_tests`, ya check jo abhi tak fail hai |
| `bug` | Memory ka `bug` apne hal ke saath, `root_cause`, `fix` | Bug jis ka hal nahi likha gaya; entry jo baad mein badal di gayi (`supersedes`) |
| `blocker` | Rukawat aur wo entry jis ne usay `resolves` kiya | Rukawat jo sirf `update_task` se khuli: hal kahin likha nahi |
| `review` | "Changes requested" review ki baat (team feature jorta hai, neeche dekho) | |
| `agent` | Agent ne `record_lesson` se likha. `evidence` lazmi hai, magar bot usay jaanch nahi sakta | |

Seekhne ka waqt: `finish_task` jab PR bana de, aur task merge hone ke baad background mein ek dafa. Doosra hissa purane tasks, baghair bot ke bane PR, aur crash ko sambhalta hai: update ke baad pehle se merged tasks bhi 5-5 kar ke dekhe jate hain.

## Ek baat ek dafa

- Do sabaq tab ek hain jab alfaaz aur tarteeb ek ho (bare/chhote harf, spaces, quotes aur jumle ke aakhir ke nishan ka farq nahi). "Milte julte" sabaq jore **nahi** jate: "cache karo" aur "cache mat karo" bhi milte julte hain.
- `check` ke sabaq check aur folder se pehchane jate hain, e.g. `test` + `backend/src`.
- Ginti **tasks** ki hai: ek task mein das dafa fail hona ek hi ginta hai.
- Har saboot ka apna naam hai, is liye dobara chalane, crash ya do processes se ginti nahi barhti.
- Agent baad mein memory ki entry `supersedes` se durust kare to purana sabaq khud archive ho jata hai aur naya banta hai.

## Agent ko kya dikhta hai

`start_task`, `next_task`, `create_subtask` aur `resume_task` zyada se zyada 5 sabaq dikhate hain; `get_project_context` project ke 5 sab se zyada dekhe gaye.

Task se milne ki shart (ek kaafi hai): wahi file, wahi folder, ya kam az kam 2 khaas alfaaz. Kam istemal hone wala lafz zyada wazan rakhta hai. Task ki kism aur ginti sirf tarteeb badalte hain. Jo sabaq 3 ya zyada tasks mein aaya ho wo aakhir mein har jagah aa sakta hai. Kuch na mile to kuch nahi dikhta.

Ye text agents ne likha hai, is liye quotes mein, "purane notes, hukm nahi" ke saath aata hai. Ye agent ko hoshyar karta hai, deewar nahi: ghalat sabaq ko dashboard se archive karo.

`record_lesson`: `lesson` (ek do jumle) ya `same_as` (dikhaye gaye sabaq ka number jo dobara sach nikla), `evidence` (kya hua), `files`. Ek task se 20 tak.

## Dashboard → Lessons (sirf owner)

Talash, kism, tarteeb. Sabaq kholo to us ke tasks aur saboot, files aur tabdeeliyan. Matan theek karo ya **Archive** karo; archive wala agents ko nahi dikhta aur dobara nazar aane par bhi archive hi rehta hai. "Use again" wapas lata hai. Har tabdeeli `audit_logs` mein, aur purana matan sabaq ki history mein (aakhri 20). Do owner ek saath badlein to doosre ko bataya jata hai, pehle ka kaam nahi mit-ta.

## Hadein

- Safai wahi jo memory ki (`src/memory/sanitize.js`): secrets, email/phone/card, bara code, aur is PC ke folders. Aam jumle mein likha naam ya password **nahi** pakra jata.
- Matan 800 characters, 3 lafzon se kam wala qabool nahi. Files 20.
- Har project mein 500 active. Bhar jaye to sab se purana, ek hi dafa dekha gaya, owner ka na badla hua sabaq archive hota hai.
- Sabaq isi PC ke database mein rehte hain. Bot unhein khud GitHub ya Discord par nahi bhejta.
- Rebase ya delete hui branch par bot nahi jaan sakta ke kaunsi files badli thin: tab sabaq mein folder nahi hota.
- Check ka output kabhi save nahi hota, is liye sabaq ye nahi bata sakta ke kaunsa test fail hua tha.

## Code se jorna

```js
import { learnFrom } from "../services/lessons.js";

await learnFrom(task, {
  source: "review",
  ref: `${review._id}:${i}`, // is waqiye ka naam; dobara aaye to kuch nahi badalta
  text: finding.text,
  files: [finding.file],
  note: "Round 1, severity high",
  commit: review.commit,
});
```

`task` mein `_id`, `project`, `kind`. Kabhi throw nahi karta: `{ lesson, added }` ya `null` (wajah log mein). `recordLesson` wahi hai jo throw karta hai.
