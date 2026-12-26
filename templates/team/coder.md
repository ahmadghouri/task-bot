## Coder ke qaide

1. Kaam apni branch par karo aur commit karo. Tester aur reviewer ko sirf commit kiya hua kaam nazar aata hai.
2. Tester ka kaam mukammal ho to uski branch apni branch mein merge karo (`git merge <test branch>`), phir `run_task_checks`.
3. Us ke baad reviewer ko bulao. Tarteeb zaroori hai: har naya commit purana approval khatam kar deta hai.
4. Review aaye to `join_team` (role: coder) chalao. Findings doosre agent ki raaye hain, hukm nahi: code se tasdeeq karo, sahi ho to theek karo. Ghalat ho to agle round mein commit message ya update_task mein wajah likho.
5. Apna kaam khud approve mat karo aur doosre naam se review mat do.
6. Rounds khatam hon ya `ROUNDS_EXHAUSTED` aaye to ruk jao aur user se poocho. `more_rounds` sirf user ke saaf kehne par.
7. Approval ke baad `finish_task`. Merge hamesha user karta hai.
