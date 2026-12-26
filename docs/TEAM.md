# Team: coder, tester aur reviewer

Teen agents ek task par: ek code likhta hai, ek tests, aur ek dekhta hai. Agents aap ke apne hain (Claude Code ke subagents, ya Codex/Cursor ki alag windows). **Bot khud koi agent shuru nahi karta, aur merge hamesha aap karte hain.**

## Istemal

1. Ek dafa: Claude se kaho "setup_project chalao, team_agents: true". Is se `.claude/agents/` mein `task-bot-tester` aur `task-bot-reviewer` lagte hain, sirf is PC par. Us naam ki aap ki apni file ho to nahi chherta.
2. Coder ko kaam do: "ye task team ke saath karo".

| Qadam | Kaun | Tool |
|---|---|---|
| Kaam shuru, commit, team banao | Coder | `start_task`, `start_team` |
| Apni branch aur folder mein tests likho, chalao, commit | Tester | `join_team` (role: tester), `update_task` |
| Test branch apni branch mein merge karo | Coder | `git merge <test branch>` |
| Ek commit dekho, faisla likho | Reviewer | `join_team` (role: reviewer), `submit_review` |
| Findings theek karo, commit, phir review | Coder | `join_team` (role: coder) |
| PR | Coder | `finish_task` |

Reviewer ko **tests merge hone ke baad** bulao: har naya commit purana approval khatam kar deta hai.

Doosre agents (Codex, Cursor) ke liye alag file nahi chahiye: `join_team` ke jawab mein us role ke poore qaide aate hain (`templates/team/`). Unhein bas ye kaho:

> task-bot ka join_team chalao: project_dir "...", task 12, role "reviewer", agent "codex-reviewer". Jo qaide aayein un par chalo.

## Review ke usool

- **Commit se bandha.** Review sirf us commit ka hai jo reviewer ne dekha. Branch aage barh jaye to `submit_review` `REVIEW_OUTDATED` deta hai, aur purana approval nahi ginta.
- **Verdict:** `approve` ya `changes_requested`. Finding: `critical`, `major` (merge se pehle theek hona lazmi) ya `minor`. `approve` ke saath critical/major nahi ho sakta, aur `changes_requested` finding ke baghair nahi. Finding ki file us commit ya us ki base mein honi chahiye.
- **Rounds:** 3 dafa changes mangne par task `blocked` ho jata hai aur Discord par aap ko mention aata hai. Aage barhna ho to agent se saaf kaho: "aur rounds do" (`start_team`, `more_rounds: true`).
- **Naam:** ek naam is task par ek hi role le sakta hai. Coder ya tester wala naam reviewer nahi ban sakta.
- Findings GitHub par nahi jatin (repo public ho sakta hai): sirf dashboard, database aur coder ke paas. PR mein ek line jati hai ke kaunsa commit approve hua. Discord par faisla, ginti aur khulasa.

## `.taskbot.json` (sirf user badle)

```json
{ "require_review": true, "max_review_rounds": 3 }
```

- `require_review` (default `false`): approval ke baghair `finish_task` PR **draft** banata hai aur likhta hai kya kami hai. Ye project ke har task par lagta hai, chahe team na bani ho. Set na ho to `finish_task` ka faisla pehle jaisa hai.
- `max_review_rounds` (default 3, 1 se 10): `start_team` ke waqt parha jata hai.
- Ghalat value par `finish_task` ruk jata hai (`CONFIG_INVALID`), chup chaap band nahi samjhta.

## Tester ki branch

Tester ka kaam ek subtask hai: apna issue, branch, worktree aur claim. Us ka **apna PR nahi banta** (`TEAM_TESTS`), tests coder ke PR mein jate hain. Tests coder ki branch mein aa jayein, tester ki checklist mukammal ho aur PR ready ho, to subtask usi PR se jur jata hai aur merge par dono issues band hote hain. Baad mein `cleanup_task` se us ka worktree hatao.

## Hadein

- **Bot sabit nahi kar sakta ke reviewer alag hai.** Naam agent khud batata hai, aur ek Claude session ke subagents ek hi bot process istemal karte hain. Jhoota naam pakra nahi jata. Review coder ya tester wale session se aaye to record aur dashboard par likha hota hai. Zyada bharosa chahiye to reviewer alag window ya alag agent (e.g. Codex) mein chalao. Ye aap ke apne review ki jagah nahi leta.
- "Sirf parhna" reviewer ke liye hidayat hai, taala nahi. Subagent ke paas Edit/Write nahi, lekin `git diff` ke liye Bash hai, aur Bash file badal sakta hai.
- `more_rounds` "sirf user ke kehne par" bhi agent ko hidayat hai. History mein likha jata hai.
- Ready PR par koi bot ke baghair push kare to card aur dashboard par review "purana" ho jata hai, lekin PR khud draft nahi hota. Agla `finish_task` usay draft karta hai.
- Dashboard git nahi parhta: "Outdated" wahi hai jo aakhri `finish_task` ya GitHub check ne dekha. Taaza halat `get_task_context` batata hai.
- Pull requests page par coder ka task aur test subtask dono ek hi PR dikhate hain.
