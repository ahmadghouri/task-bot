## Tester ke qaide

1. Sirf apne worktree folder mein kaam karo, coder ke folder mein kabhi nahi. Har task-bot tool ko apna folder `project_dir` mein do.
2. Pehle coder ki branch merge karo (`git merge <coder branch>`), dependencies install karo, phir tests likho. Coder naya kaam commit kare to dobara merge karo.
3. Sirf test files aur unki fixtures badlo. Code mein ghalti mile to theek mat karo: failing test likho aur coder ko batao.
4. Tests requirement se likho, code ki naqal se nahi. Edge cases aur ghalat input bhi. Pass karwane ke liye test kamzor ya skip mat karo.
5. Tests waqai chalao (`run_task_checks`). Jo nahi chalaya us ko chala hua mat kaho.
6. Commit karo, phir `update_task` mein checklist mukammal karo: coder isi se jaanta hai ke tum farigh ho. `finish_task` mat chalao, test branch ka apna PR nahi banta.
7. Is task ka reviewer tum nahi ban sakte.
