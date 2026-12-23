import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { check } from "../src/guard.js";
import { BOT, hook, makeRepo, git } from "./support/harness.mjs";
import fs from "node:fs";

const REPO = path.resolve("/fake/repo");
const inside = (p) => p === REPO || p.startsWith(REPO + path.sep);
const run = (branch, tool, input, base = "main") =>
  check({ tool, input, cwd: REPO }, (p) => (inside(p) ? { branch, protectedBranches: new Set(["main", "master", base]) } : null));

const blockedOnMain = [
  "git commit -m x", "git -C . commit -m x", "git -c user.name=a commit -m x", "FOO=1 git commit -m x", "cd sub && git merge x",
  "bash -c 'git commit -m x'", "echo $(git commit -m x)", 'echo "$(rm a.txt)"', "echo hi > file.txt", "echo x >> f.log", "cmd 2> err.txt", "cmd &> all.txt",
  "sed -i s/a/b/ f.txt", "sed -i.bak s/a/b/ f.txt", "cat a | tee b", "rm a.txt", "mv a b", "cp /tmp/x ./x", "touch new.js",
  "node -e \"require('fs').writeFileSync('a','b')\"", "python -c \"open('a','w').write('b')\"", "python - <<'EOF'\nopen('a', 'w')\nEOF",
  "cat > f <<EOF\nhello\nEOF", "true; git rebase x", "git push", "git push origin HEAD", "npx foo | xargs rm a.txt",
];
const blockedAnywhere = [
  "git push origin main", "git push origin HEAD:main", "git push origin feat/x:refs/heads/main", "git push -f origin feat/x", "git push --force-with-lease", "git push -uf origin feat/x",
  "git push origin +feat/x", "git push origin :feat/x", "git push origin --delete feat/x", "git push --all", "git push --no-verify", "git -c core.hooksPath=/dev/null push",
  "git branch -D feat/x", "gh pr merge 5", "gh pr merge 5 --squash", "gh -R a/b pr merge 5", "gh api -X PUT repos/a/b/pulls/5/merge", "gh repo delete a/b",
];
const allowedOnMain = [
  "git status", "git log --oneline", "git pull", "git fetch", "git switch -c feat/x", "ls > /dev/null 2>&1", "grep -r foo . 2>/dev/null", "npm test 2>&1 | tail -5",
  'node -e "[1].map(x=>x)"', "echo 'a > b; rm c'", 'grep "git push origin main" README.md', "cp a.txt /tmp/a.txt", "rm /tmp/junk", "echo hi > /tmp/x", "npm run rm-cache", "cat <<'EOF'\nrm -rf x\nEOF", "sed -n 1,5p a.txt",
];
const allowedOnFeature = ["git commit -m 'rm main > x'", "git push", "git push -u origin feat/x", "git push origin feat/main-nav", "rm a.txt", "echo hi > a", "gh pr view 5", "gh pr list", "git branch -d old"];

for (const c of blockedOnMain) test(`main: blocks ${JSON.stringify(c)}`, () => assert.ok(run("main", "Bash", { command: c })));
for (const c of blockedAnywhere) test(`feature: blocks ${c}`, () => assert.ok(run("feat/x", "Bash", { command: c })));
for (const c of allowedOnMain) test(`main: allows ${JSON.stringify(c)}`, () => assert.equal(run("main", "Bash", { command: c }), null));
for (const c of allowedOnFeature) test(`feature: allows ${c}`, () => assert.equal(run("feat/x", "Bash", { command: c }), null));

for (const c of ["Set-Content a.txt hi", "'x' | Out-File a.txt", "Remove-Item -Recurse -Force src", "Copy-Item C:\\zz\\a.txt -Destination b.txt", "New-Item -ItemType File x.js", "& git commit -m x", "'a' > b.txt", "Set-Content -Path a.txt -Value hi"])
  test(`PowerShell main: blocks ${c}`, () => assert.ok(run("main", "PowerShell", { command: c })));
for (const c of ["Get-Content a.txt", "Get-ChildItem | Select-Object -First 5", "npm test 2>$null", "Copy-Item a.txt -Destination C:\\zz\\b.txt", "git commit --help > $null; git status".replace("git commit --help > $null; ", "")])
  test(`PowerShell main: allows ${c}`, () => assert.equal(run("main", "PowerShell", { command: c }), null));

test("a custom base branch is protected", () => {
  assert.ok(run("develop", "Write", { file_path: path.join(REPO, "x.js") }, "develop"));
  assert.ok(run("feat/x", "Bash", { command: "git push origin develop" }, "develop"));
});
test("the quality gate config cannot be edited by an agent, on any branch", () => {
  assert.ok(run("feat/x", "Write", { file_path: path.join(REPO, ".taskbot.json") }));
  assert.ok(run("feat/x", "Bash", { command: "echo '{}' > .taskbot.json" }));
});

test("an agent cannot change the runner's settings, approve a run or start the runner", () => {
  const bash = (command) => run("feat/x", "Bash", { command });
  const ps = (command) => run("feat/x", "PowerShell", { command });
  for (const f of ["runner.config.json", "Runner.Config.JSON"]) assert.ok(run("feat/x", "Write", { file_path: path.join(REPO, f) }), f);
  const bot = BOT.replace(/\\/g, "/");
  for (const c of ["echo '{}' > runner.config.json", "cp x.json runner.config.json", "rm runner.config.json", "sed -i s/false/true/ runner.config.json",
    "node -e \"require('fs').writeFileSync('runner.config.json','{}')\"", "npm run approve-run -- 5", "npm --prefix ../bot run approve-run 5", "node scripts/approve-run.js 5",
    "echo 1234 | node /x/scripts/approve-run.js 5", "bash -c 'npm run approve-run'", "node --run approve-run", "./scripts/approve-run.js 5",
    `node "${bot}/runner.js"`, `cd "${bot}" && node runner.js`, `cd "${bot}" && npm run runner`, `npm --prefix "${bot}" run runner`]) assert.ok(bash(c), c);
  for (const c of ["Set-Content runner.config.json '{}'", "Start-Process node -ArgumentList 'scripts/approve-run.js 5'", "& node scripts\\approve-run.js 5"]) assert.ok(ps(c), c);
  for (const c of ["cat runner.config.json", "cat scripts/approve-run.js", "git add scripts/approve-run.js runner.js", "node runner.js", "npm run runner", "node --test test/runner.test.js", "npm test"]) assert.equal(bash(c), null, c);
});

test("real hook process", async (t) => {
  const x = makeRepo(t);
  const d = makeRepo(t, { base: "develop" });
  d.configure({ base_branch: "develop" });
  assert.ok(hook(x.dir, "Write", { file_path: path.join(x.dir, "new", "deep", "x.js") }).blocked, "new file in a new folder");
  assert.ok(hook(d.dir, "Write", { file_path: path.join(d.dir, "x.js") }).blocked, "develop from config");
  assert.ok(hook(x.box, "Bash", { command: "cd work && git commit -m x" }).blocked, "cd into the repo");
  assert.equal(hook(x.dir, "Bash", { command: "git status" }).status, 0);
  assert.equal(hook(x.dir, "Write", { file_path: path.join(x.box, "outside.txt") }).status, 0);
  git(x.dir, "switch", "-qc", "feat/1-x");
  assert.equal(hook(x.dir, "Write", { file_path: path.join(x.dir, "x.js") }).status, 0);
  fs.writeFileSync(path.join(x.dir, ".taskbot.json"), "{broken");
  assert.ok(hook(x.dir, "Write", { file_path: path.join(x.dir, "x.js") }).blocked, "fails closed");
});
