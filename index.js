// Task Bot — Development Workflow MCP Server
// Tools: start_task, update_task, finish_task, task_status, resume_task, setup_project
// GitHub: `gh` CLI (user ka logged-in account) | Discord: webhook (.env)

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { exec, execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const execFileP = promisify(execFile);
const execP = promisify(exec);
const BOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- .env loader (no dependency) ----------
function loadEnv() {
  const envPath = path.join(BOT_DIR, ".env");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}
loadEnv();
const WEBHOOK = process.env.DISCORD_WEBHOOK_URL || "";

// ---------- helpers ----------
async function run(cmd, args, cwd) {
  try {
    const { stdout } = await execFileP(cmd, args, {
      cwd,
      windowsHide: true,
      maxBuffer: 10 * 1024 * 1024,
    });
    return { ok: true, out: stdout.trim() };
  } catch (e) {
    return {
      ok: false,
      out: ((e.stdout || "") + "\n" + (e.stderr || e.message || "")).trim(),
    };
  }
}
// Tests waghaira ke liye — shell ke saath (npm test, pytest ...)
async function runShell(cmd, cwd, timeoutMs = 10 * 60 * 1000) {
  try {
    const { stdout, stderr } = await execP(cmd, {
      cwd, windowsHide: true, timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024,
    });
    return { ok: true, out: (stdout + "\n" + stderr).trim() };
  } catch (e) {
    return { ok: false, out: ((e.stdout || "") + "\n" + (e.stderr || e.message || "")).trim() };
  }
}
const git = (dir, ...a) => run("git", ["-C", dir, ...a]);
const gh = (dir, ...a) => run("gh", a, dir);

// GitHub failure recovery: network/transient error par ek retry
async function ghRetry(dir, ...a) {
  let r = await gh(dir, ...a);
  if (!r.ok && /timeout|timed out|connection|network|could not resolve|rate limit|502|503/i.test(r.out)) {
    await sleep(2000);
    r = await gh(dir, ...a);
  }
  return r;
}

function statePath(dir) {
  return path.join(dir, ".git", "taskbot-state.json");
}
function loadState(dir) {
  try {
    return JSON.parse(fs.readFileSync(statePath(dir), "utf8"));
  } catch {
    return { tasks: {} };
  }
}
function saveState(dir, s) {
  fs.writeFileSync(statePath(dir), JSON.stringify(s, null, 2));
}

function slugify(t) {
  return t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

function humanDuration(ms) {
  if (!isFinite(ms) || ms < 0) return "?";
  const m = Math.round(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return m + "m";
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

async function defaultBranch(dir) {
  const r = await ghRetry(dir, "repo", "view", "--json", "defaultBranchRef", "-q", ".defaultBranchRef.name");
  if (r.ok && r.out) return r.out;
  const g = await git(dir, "symbolic-ref", "--short", "refs/remotes/origin/HEAD");
  if (g.ok && g.out) return g.out.replace(/^origin\//, "");
  return "main";
}

// Repo auto-detect: project_dir optional, repo-root normalize
async function resolveRepo(project_dir) {
  const dir = path.resolve(project_dir || process.cwd());
  if (!fs.existsSync(dir)) return { err: `project_dir nahi mila: ${dir}` };
  const r = await git(dir, "rev-parse", "--show-toplevel");
  if (!r.ok) return { err: `Ye git repo nahi hai: ${dir}. Pehle git init / clone karein, ya project_dir sahi dein.` };
  return { root: r.out };
}

// Project config (.taskbot.json): { "test_command": "npm test" }
function projectConfig(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, ".taskbot.json"), "utf8"));
  } catch {
    return {};
  }
}

// ---------- Labels ----------
const LABEL_COLORS = {
  bug: "d73a4a", enhancement: "a2eeef", documentation: "0075ca",
  chore: "cfd3d7", refactor: "c5def5",
  "high priority": "b60205", "medium priority": "fbca04", "low priority": "0e8a16",
};
const KIND_LABEL = { feat: "enhancement", fix: "bug", docs: "documentation", chore: "chore", refactor: "refactor" };
const KIND_DISPLAY = { feat: "Feature", fix: "Bug fix", docs: "Docs", chore: "Chore", refactor: "Refactor" };

async function applyLabels(dir, issueNum, labels) {
  const applied = [];
  for (const name of labels) {
    await gh(dir, "label", "create", name, "--color", LABEL_COLORS[name] || "1d76db"); // exist ho to fail — koi masla nahi
    const r = await ghRetry(dir, "issue", "edit", String(issueNum), "--add-label", name);
    if (r.ok) applied.push(name);
  }
  return applied;
}

// ---------- Discord (retry + offline queue) ----------
// Forum channel: pehla message naya post (thread) banata hai, baqi usi thread mein.
// Text channel: thread_name invalid hota hai to plain message fallback.
async function sendOne(root, branch, { content, embed, threadName }, attempts = 3) {
  const state = loadState(root);
  const task = state.tasks[branch] || {};
  let url = WEBHOOK + (WEBHOOK.includes("?") ? "&" : "?") + "wait=true";
  const body = { username: "DevFlow Bot" };
  if (content) body.content = content.slice(0, 1900);
  if (embed) body.embeds = [embed];
  if (task.discord_thread_id) url += "&thread_id=" + task.discord_thread_id;
  else if (threadName && task.discord_mode !== "plain") body.thread_name = threadName.slice(0, 95);

  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 429) {
        const j = await res.json().catch(() => ({}));
        await sleep(Math.min((j.retry_after || 2) * 1000, 10000));
        continue;
      }
      if (res.status >= 500) { await sleep(1500 * (i + 1)); continue; }
      if (!res.ok && body.thread_name) {
        // text channel hai — thread ke baghair dobara
        delete body.thread_name;
        task.discord_mode = "plain";
        continue;
      }
      if (!res.ok) return { sent: false, note: `Discord error ${res.status}` };
      const json = await res.json().catch(() => ({}));
      if (!task.discord_thread_id && json.channel_id && task.discord_mode !== "plain" && threadName) {
        task.discord_thread_id = json.channel_id;
      }
      const s = loadState(root);
      s.tasks[branch] = { ...(s.tasks[branch] || {}), ...task };
      saveState(root, s);
      return { sent: true };
    } catch {
      await sleep(1500 * (i + 1));
    }
  }
  return { sent: false, note: "Discord: network fail (retries khatam)" };
}

async function discordSend(root, branch, payload) {
  if (!WEBHOOK) return { sent: false, note: "DISCORD_WEBHOOK_URL set nahi (.env) — Discord skip" };

  // Failure recovery: pehle queued (purane fail hue) messages bhejo
  let state = loadState(root);
  if (state.discord_queue?.length) {
    const queue = state.discord_queue;
    state.discord_queue = [];
    saveState(root, state);
    const still = [];
    for (const q of queue) {
      const r = await sendOne(root, q.branch, q.payload, 1);
      if (!r.sent) still.push(q);
    }
    if (still.length) {
      state = loadState(root);
      state.discord_queue = [...(state.discord_queue || []), ...still];
      saveState(root, state);
    }
  }

  const r = await sendOne(root, branch, payload);
  if (!r.sent && !/error 4/.test(r.note || "")) {
    state = loadState(root);
    state.discord_queue = [...(state.discord_queue || []), { branch, payload, ts: Date.now() }];
    saveState(root, state);
    return { sent: false, note: r.note + " — queue mein save, agle message ke saath khud chala jayega" };
  }
  return r;
}

// ---------- PR merge sync ----------
// Review wale tasks ke PR check karo; merged → Discord + state update
async function syncMerged(root) {
  const notes = [];
  const state = loadState(root);
  for (const [branch, t] of Object.entries(state.tasks)) {
    if (t.status !== "review" || !t.pr_url) continue;
    const r = await ghRetry(root, "pr", "view", t.pr_url, "--json", "state", "-q", ".state");
    if (!r.ok) continue;
    if (r.out === "MERGED") {
      t.status = "done";
      t.finished = t.finished || new Date().toISOString();
      t.duration = humanDuration(new Date(t.finished) - new Date(t.started));
      saveState(root, state);
      await discordSend(root, branch, {
        embed: {
          title: `🎉 Task #${t.issue} — Merged`,
          description: `PR merge ho gaya, issue #${t.issue} closed.`,
          color: 0x9b59b6,
          fields: [
            { name: "Status", value: "✅ Done", inline: true },
            { name: "Duration", value: t.duration, inline: true },
          ],
        },
      });
      notes.push(`#${t.issue} merged — Discord status update ho gaya`);
    } else if (r.out === "CLOSED") {
      t.status = "closed";
      saveState(root, state);
      notes.push(`#${t.issue} ka PR bina merge band hua (status: closed)`);
    }
  }
  return notes;
}

const text = (s) => ({ content: [{ type: "text", text: s }] });
const PROJECT_DIR_SCHEMA = z.string().optional()
  .describe("Project repo ka path (na do to current directory auto-detect; repo-root khud nikal leta hai)");

// ---------- server ----------
const server = new McpServer({ name: "task-bot", version: "2.0.0" });

server.registerTool(
  "start_task",
  {
    description:
      "Naya kaam shuru karo: GitHub issue + checklist banata hai, feature branch bana kar checkout karta hai, Discord par ticket post karta hai. Koi bhi code change se PEHLE ye chalao. Duplicate task/branch se khud bachata hai.",
    inputSchema: {
      project_dir: PROJECT_DIR_SCHEMA,
      title: z.string().describe("Task ka chhota clear title, e.g. 'Make navbar responsive'"),
      description: z.string().describe("Task ki tafseel: kya karna hai, kyun, approach"),
      checklist: z.array(z.string()).describe("Kaam ke steps (3-7 items)"),
      kind: z.enum(["feat", "fix", "chore", "docs", "refactor"]).default("feat")
        .describe("Branch prefix ke liye task ki qisam"),
      priority: z.enum(["low", "medium", "high"]).default("medium").describe("Task ki priority"),
      agent: z.string().default("Claude Code").describe("Kaam karne wala agent (Claude Code / Codex / Cursor)"),
      extra_labels: z.array(z.string()).optional().describe("Mazeed labels, e.g. ['backend', 'ui']"),
    },
  },
  async ({ project_dir, title, description, checklist, kind, priority, agent, extra_labels }) => {
    const { err, root } = await resolveRepo(project_dir);
    if (err) return text("❌ " + err);

    // Uncommitted changes → branch switch block
    const dirty = await git(root, "status", "--porcelain");
    if (dirty.ok && dirty.out)
      return text("❌ Working tree mein uncommitted changes hain — branch switch block. Pehle commit ya stash karo, phir start_task dobara chalao.\n" + dirty.out);

    // Purane review tasks ka merge-status sync (best effort)
    const syncNotes = await syncMerged(root);

    // Duplicate check 1: state mein same title ka chalta task?
    const slug = slugify(title);
    const state0 = loadState(root);
    const dup = Object.entries(state0.tasks).find(
      ([, t]) => t.status === "in_progress" &&
        (t.title.toLowerCase() === title.toLowerCase() || slugify(t.title) === slug)
    );
    if (dup)
      return text(`❌ Duplicate: ye task pehle se chal raha hai — #${dup[1].issue} "${dup[1].title}" (branch \`${dup[0]}\`).\nResume karne ke liye resume_task chalao. Naya alag kaam hai to title badlo.`);

    // Duplicate check 2: GitHub par same title ka open issue? → dobara issue mat banao, usi ko reuse karo
    let issueNum, issueUrl, reused = false;
    const search = await ghRetry(root, "issue", "list", "--state", "open", "--search", `${title} in:title`, "--json", "number,title,url");
    if (search.ok && search.out) {
      try {
        const found = JSON.parse(search.out).find((i) => i.title.toLowerCase() === title.toLowerCase());
        if (found) { issueNum = String(found.number); issueUrl = found.url; reused = true; }
      } catch {}
    }

    const base = await defaultBranch(root);
    const checklistMd = checklist.map((c) => `- [ ] ${c}`).join("\n");

    if (!reused) {
      const issue = await gh(root, "issue", "create", "--title", title, "--body",
        `${description}\n\n## Acceptance criteria\n${checklistMd}`);
      if (!issue.ok) return text("❌ Issue nahi bana (GitHub error — thori dair baad dobara try karo):\n" + issue.out);
      issueUrl = issue.out.split(/\s+/).pop();
      issueNum = (issueUrl.match(/\/(\d+)$/) || [])[1];
      if (!issueNum) return text("❌ Issue number parse nahi hua: " + issue.out);
    }

    // Duplicate check 3: branch pehle se to nahi (local ya remote)?
    const branch = `${kind}/${issueNum}-${slug}`;
    const localB = await git(root, "rev-parse", "--verify", "--quiet", branch);
    const remoteB = await git(root, "ls-remote", "--exit-code", "--heads", "origin", branch);
    if (localB.ok || remoteB.ok)
      return text(`❌ Branch \`${branch}\` pehle se maujood hai — ye task already shuru ho chuka hai (issue #${issueNum}).\n\`git checkout ${branch}\` kar ke resume_task chalao.`);

    // Labels: type + priority + extra (best-effort)
    const labels = [KIND_LABEL[kind], `${priority} priority`, ...(extra_labels || [])];
    const applied = await applyLabels(root, issueNum, labels);

    await git(root, "fetch", "origin", base);
    let co = await git(root, "checkout", "-b", branch, `origin/${base}`);
    if (!co.ok) co = await git(root, "checkout", "-b", branch, base);
    if (!co.ok) return text(`❌ Branch nahi bani (issue #${issueNum} ${reused ? "reuse hua" : "ban chuka hai"}):\n` + co.out);

    // Issue body mein Branch + Assigned agent section
    const fullBody =
      `${description}\n\n## Acceptance criteria\n${checklistMd}\n\n## Branch\n\`${branch}\`\n\n**Assigned agent:** ${agent}`;
    const tmp = path.join(BOT_DIR, ".issue-body.tmp");
    fs.writeFileSync(tmp, fullBody);
    await ghRetry(root, "issue", "edit", String(issueNum), "--body-file", tmp);
    fs.unlinkSync(tmp);

    const startedISO = new Date().toISOString();
    const state = loadState(root);
    state.tasks[branch] = {
      issue: Number(issueNum), issue_url: issueUrl, title, base, agent, priority, kind,
      status: "in_progress", started: startedISO,
    };
    saveState(root, state);

    const repoName = (await ghRetry(root, "repo", "view", "--json", "name", "-q", ".name")).out || path.basename(root);
    const d = await discordSend(root, branch, {
      content: "New development task",
      threadName: `#${issueNum} ${title}`,
      embed: {
        title: `#${issueNum} ${title}`,
        description: description.slice(0, 350),
        color: 0xe67e22,
        fields: [
          { name: "Project", value: repoName, inline: true },
          { name: "Agent", value: agent, inline: true },
          { name: "Priority", value: priority[0].toUpperCase() + priority.slice(1), inline: true },
          { name: "Type", value: KIND_DISPLAY[kind], inline: true },
          { name: "Branch", value: "`" + branch + "`", inline: false },
          { name: "Status", value: "🟠 In Progress", inline: true },
          { name: "Started", value: new Date(startedISO).toLocaleString(), inline: true },
          { name: "Issue", value: issueUrl, inline: false },
        ],
      },
    });

    return text(
      `✅ Task shuru ho gaya\n- Issue: #${issueNum} ${issueUrl}${reused ? " (same title ka open issue mila — reuse kiya, duplicate nahi banaya)" : ""}\n- Labels: ${applied.join(", ") || "koi nahi"}\n- Branch: ${branch} (checkout ho chuki hai)\n- Base: ${base}\n- Discord: ${d.sent ? "ticket ban gaya" : d.note}${syncNotes.length ? "\n- Sync: " + syncNotes.join("; ") : ""}\n\nAb is branch par kaam karo. Bare steps ke baad update_task, aur mukammal hone par finish_task chalao.`
    );
  }
);

server.registerTool(
  "update_task",
  {
    description:
      "Chalte task par progress report: GitHub issue par comment + Discord ticket mein update. Checklist items tick bhi kar sakta hai.",
    inputSchema: {
      project_dir: PROJECT_DIR_SCHEMA,
      note: z.string().describe("Progress note — kya hua, kya chal raha hai, koi rukawat"),
      completed_items: z.array(z.string()).optional()
        .describe("Checklist ke jo items mukammal ho gaye (issue wale text se milta-julta likho)"),
    },
  },
  async ({ project_dir, note, completed_items }) => {
    const { err, root } = await resolveRepo(project_dir);
    if (err) return text("❌ " + err);
    const br = await git(root, "rev-parse", "--abbrev-ref", "HEAD");
    const branch = br.out;
    const task = loadState(root).tasks[branch];
    if (!task) return text(`❌ Branch '${branch}' ka koi active task nahi. Pehle start_task chalao (ya resume_task agar task pehle se hai).`);

    let ticked = [];
    if (completed_items?.length) {
      const bodyR = await ghRetry(root, "issue", "view", String(task.issue), "--json", "body", "-q", ".body");
      if (bodyR.ok) {
        let body = bodyR.out;
        for (const item of completed_items) {
          const needle = item.toLowerCase().slice(0, 30);
          body = body
            .split("\n")
            .map((l) => {
              if (l.toLowerCase().includes(needle) && l.includes("- [ ]")) {
                ticked.push(item);
                return l.replace("- [ ]", "- [x]");
              }
              return l;
            })
            .join("\n");
        }
        if (ticked.length) {
          const tmp = path.join(BOT_DIR, ".issue-body.tmp");
          fs.writeFileSync(tmp, body);
          await ghRetry(root, "issue", "edit", String(task.issue), "--body-file", tmp);
          fs.unlinkSync(tmp);
        }
      }
    }

    const comment = `**Progress:** ${note}` + (ticked.length ? `\n\nMukammal: ${ticked.map((t) => `✅ ${t}`).join(", ")}` : "");
    const c = await ghRetry(root, "issue", "comment", String(task.issue), "--body", comment);
    const d = await discordSend(root, branch, {
      embed: {
        title: `📝 Task #${task.issue} — Progress update`,
        description: note.slice(0, 1000) + (ticked.length ? `\n\n${ticked.map((t) => `✅ ${t}`).join("\n")}` : ""),
        color: 0x3498db,
      },
    });

    return text(`✅ Update ho gaya\n- Issue comment: ${c.ok ? "done" : "fail: " + c.out}\n- Checklist ticked: ${ticked.length ? ticked.join(", ") : "koi nahi"}\n- Discord: ${d.sent ? "done" : d.note}`);
  }
);

server.registerTool(
  "finish_task",
  {
    description:
      "Task mukammal: tests chala kar verify karta hai (fail hon to PR block), branch push karta hai, PR banata hai (issue auto-link 'Closes #N'), Discord par review-ready message. Chalane se pehle sab changes COMMIT ho chuke hon.",
    inputSchema: {
      project_dir: PROJECT_DIR_SCHEMA,
      summary: z.string().describe("PR description: kya kiya, kaise test kiya, reviewer kya dekhe"),
      test_command: z.string().optional()
        .describe("Test command, e.g. 'npm test'. Na do to project ki .taskbot.json se uthata hai; wahan bhi na ho to tests skip."),
      draft: z.boolean().default(false).describe("True ho to draft PR banega"),
    },
  },
  async ({ project_dir, summary, test_command, draft }) => {
    const { err, root } = await resolveRepo(project_dir);
    if (err) return text("❌ " + err);
    const br = await git(root, "rev-parse", "--abbrev-ref", "HEAD");
    const branch = br.out;
    const task = loadState(root).tasks[branch];
    if (!task) return text(`❌ Branch '${branch}' ka koi active task nahi. Pehle start_task chalao (ya resume_task).`);

    const dirty = await git(root, "status", "--porcelain");
    if (dirty.ok && dirty.out)
      return text("❌ Uncommitted changes hain — pehle commit karo, phir finish_task dobara:\n" + dirty.out);

    // Tests: fail → PR block
    const testCmd = test_command || projectConfig(root).test_command;
    let testNote = "not run (koi test_command nahi — .taskbot.json mein set kar sakte ho)";
    if (testCmd) {
      const t = await runShell(testCmd, root);
      if (!t.ok) {
        await discordSend(root, branch, {
          embed: {
            title: `❌ Task #${task.issue} — Tests FAIL`,
            description: "PR block kar diya gaya.\n```\n" + t.out.slice(-700) + "\n```",
            color: 0xe74c3c,
          },
        });
        return text(`❌ Tests FAIL — PR block. Pehle fix karo, phir finish_task dobara chalao.\n\nCommand: ${testCmd}\n\n${t.out.slice(-2000)}`);
      }
      testNote = `✅ passed — \`${testCmd}\``;
    }

    const push = await git(root, "push", "-u", "origin", branch);
    if (!push.ok) {
      // ek retry (network recovery)
      await sleep(2000);
      const push2 = await git(root, "push", "-u", "origin", branch);
      if (!push2.ok) return text("❌ Push fail (2 attempts):\n" + push2.out);
    }

    const duration = humanDuration(Date.now() - new Date(task.started).getTime());
    const prBody = `Closes #${task.issue}\n\n## Summary\n${summary}\n\n## Tests\n${testNote}\n\n⏱️ Duration: ${duration}\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)`;
    const args = ["pr", "create", "--title", task.title, "--body", prBody, "--base", task.base];
    if (draft) args.push("--draft");
    let pr = await gh(root, ...args);
    if (!pr.ok && /already exists/i.test(pr.out)) {
      // recovery: PR pehle se hai → uska URL utha lo
      const v = await ghRetry(root, "pr", "view", "--json", "url", "-q", ".url");
      if (v.ok) pr = { ok: true, out: v.out };
    }
    if (!pr.ok) return text("❌ PR nahi bana (branch push ho chuki hai — thori dair baad finish_task dobara chalao, duplicate nahi banega):\n" + pr.out);
    const prUrl = pr.out.split(/\s+/).pop();

    const finishedISO = new Date().toISOString();
    const state = loadState(root);
    state.tasks[branch].status = "review";
    state.tasks[branch].pr_url = prUrl;
    state.tasks[branch].finished = finishedISO;
    state.tasks[branch].duration = duration;
    saveState(root, state);

    const d = await discordSend(root, branch, {
      embed: {
        title: `✅ Task #${task.issue} — Review ready`,
        description: summary.slice(0, 800),
        color: 0x2ecc71,
        fields: [
          { name: "Pull Request", value: prUrl, inline: false },
          { name: "Tests", value: testCmd ? "✅ Passed" : "—", inline: true },
          { name: "Status", value: "🟣 Review", inline: true },
          { name: "Duration", value: duration, inline: true },
        ],
        footer: { text: `Merge hote hi issue #${task.issue} auto-close ho jayega` },
      },
    });

    return text(`✅ Task mukammal\n- Tests: ${testNote}\n- PR: ${prUrl}${draft ? " (draft)" : ""}\n- Duration: ${duration}\n- Issue #${task.issue} PR merge par auto-close hoga\n- Discord: ${d.sent ? "done" : d.note}\n\nAb user PR review kar ke merge karega.`);
  }
);

server.registerTool(
  "resume_task",
  {
    description:
      "Agent restart/crash ke baad chalta task wapas uthao: current (ya di gayi) branch ka task, bachi hui checklist, PR status aur agla qadam batata hai. State record ghum ho to issue se rebuild kar leta hai.",
    inputSchema: {
      project_dir: PROJECT_DIR_SCHEMA,
      branch: z.string().optional().describe("Task wali branch (na do to current branch)"),
    },
  },
  async ({ project_dir, branch }) => {
    const { err, root } = await resolveRepo(project_dir);
    if (err) return text("❌ " + err);
    const head = (await git(root, "rev-parse", "--abbrev-ref", "HEAD")).out;
    const br = branch || head;

    // Agar doosri branch mangi hai to checkout (sirf clean tree par)
    if (br !== head) {
      const dirty = await git(root, "status", "--porcelain");
      if (dirty.ok && dirty.out)
        return text("❌ Uncommitted changes hain — branch switch block. Pehle commit/stash karo.\n" + dirty.out);
      const co = await git(root, "checkout", br);
      if (!co.ok) return text(`❌ Branch '${br}' checkout nahi hui:\n` + co.out);
    }

    const state = loadState(root);
    let task = state.tasks[br];
    let rebuilt = false;

    // State ghum gaya (naya clone / file delete)? Branch naam se issue dhoond kar rebuild
    if (!task) {
      const m = br.match(/^(feat|fix|chore|docs|refactor)\/(\d+)-/);
      if (!m)
        return text(`❌ '${br}' ka koi task record nahi, aur branch naam se issue number bhi nahi milta.\nNaya kaam hai to start_task chalao.`);
      const r = await ghRetry(root, "issue", "view", m[2], "--json", "number,title,url,state");
      if (!r.ok) return text("❌ Issue fetch fail:\n" + r.out);
      const j = JSON.parse(r.out);
      task = {
        issue: j.number, issue_url: j.url, title: j.title, kind: m[1],
        base: await defaultBranch(root),
        status: j.state === "OPEN" ? "in_progress" : "done",
        started: new Date().toISOString(), rebuilt: true,
      };
      state.tasks[br] = task;
      saveState(root, state);
      rebuilt = true;
    }

    const syncNotes = await syncMerged(root);
    const fresh = loadState(root).tasks[br];

    // Bachi hui checklist issue se
    const bodyR = await ghRetry(root, "issue", "view", String(fresh.issue), "--json", "body", "-q", ".body");
    const remaining = bodyR.ok
      ? bodyR.out.split("\n").filter((l) => l.includes("- [ ]")).map((l) => l.replace(/.*- \[ \]\s*/, "").trim())
      : [];
    const dirty = await git(root, "status", "--porcelain");

    let next;
    if (fresh.status === "done") next = "Ye task mukammal ho chuka hai (PR merged). Naye kaam ke liye start_task.";
    else if (fresh.status === "review") next = `PR review mein hai: ${fresh.pr_url}\nUser ke merge ka intezar — chaaho to doosra task start_task se shuru karo.`;
    else next = `Kaam jari rakho is branch par.${remaining.length ? ` Bachi hui checklist:\n${remaining.map((r) => `  ☐ ${r}`).join("\n")}` : ""}\nStep complete ho to update_task, sab mukammal ho to finish_task.`;

    return text(
      `🔄 Task resume\n- Task: #${fresh.issue} "${fresh.title}" [${fresh.status}]${rebuilt ? " (state issue se rebuild hua)" : ""}\n- Branch: ${br}\n- Shuru hua: ${fresh.started} (ab tak: ${humanDuration(Date.now() - new Date(fresh.started).getTime())})\n- Uncommitted changes: ${dirty.out ? "HAAN:\n" + dirty.out : "nahi"}${syncNotes.length ? "\n- Sync: " + syncNotes.join("; ") : ""}\n\n👉 ${next}`
    );
  }
);

server.registerTool(
  "task_status",
  {
    description: "Is repo ke sab tasks ki list, durations, aur merged PRs ka Discord sync. Current branch ka task bhi dikhata hai.",
    inputSchema: {
      project_dir: PROJECT_DIR_SCHEMA,
    },
  },
  async ({ project_dir }) => {
    const { err, root } = await resolveRepo(project_dir);
    if (err) return text("❌ " + err);
    const syncNotes = await syncMerged(root);
    const br = await git(root, "rev-parse", "--abbrev-ref", "HEAD");
    const state = loadState(root);
    const lines = Object.entries(state.tasks).map(([b, t]) => {
      const dur = t.duration || humanDuration(Date.now() - new Date(t.started).getTime());
      return `${b === br.out ? "👉" : "  "} #${t.issue} [${t.status}] ${t.title} (${b}) ⏱️ ${dur}${t.pr_url ? " PR: " + t.pr_url : ""}`;
    });
    const queued = state.discord_queue?.length ? `\n⚠️ ${state.discord_queue.length} Discord message(s) queue mein (network fail hue thay — agle message par chale jayenge)` : "";
    return text(
      (lines.length ? `Current branch: ${br.out}\n\n${lines.join("\n")}` : `Koi task record nahi. Current branch: ${br.out}`) +
      (syncNotes.length ? `\n\nSync: ${syncNotes.join("; ")}` : "") + queued
    );
  }
);

server.registerTool(
  "setup_project",
  {
    description:
      "Kisi project mein Task Bot workflow install karo: CLAUDE.local.md + AGENTS.md copy, main-branch edit/shell block hook (.claude/settings.local.json), git pre-push hook (main par direct push block), .gitignore update. Har naye project mein ek dafa chalao.",
    inputSchema: {
      project_dir: PROJECT_DIR_SCHEMA,
      test_command: z.string().optional().describe("Project ka test command (.taskbot.json mein save hoga), e.g. 'npm test'"),
    },
  },
  async ({ project_dir, test_command }) => {
    const { err, root } = await resolveRepo(project_dir);
    if (err) return text("❌ " + err);
    const done = [];

    for (const f of ["CLAUDE.local.md", "AGENTS.md"]) {
      const dst = path.join(root, f);
      if (fs.existsSync(dst)) done.push(`${f}: pehle se hai (skip)`);
      else { fs.copyFileSync(path.join(BOT_DIR, "templates", f), dst); done.push(`${f}: copy ho gayi`); }
    }

    const claudeDir = path.join(root, ".claude");
    fs.mkdirSync(claudeDir, { recursive: true });
    const sPath = path.join(claudeDir, "settings.local.json");
    let settings = {};
    try { settings = JSON.parse(fs.readFileSync(sPath, "utf8")); } catch {}
    settings.hooks ||= {};
    settings.hooks.PreToolUse ||= [];
    if (!JSON.stringify(settings.hooks.PreToolUse).includes("hook-block-main.js")) {
      settings.hooks.PreToolUse.push({
        matcher: "Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell",
        hooks: [{ type: "command", command: `node "${path.join(BOT_DIR, "hook-block-main.js")}"` }],
      });
      fs.writeFileSync(sPath, JSON.stringify(settings, null, 2));
      done.push("main-block hook (edits + shell): install ho gaya");
    } else done.push("main-block hook: pehle se hai");

    const hookPath = path.join(root, ".git", "hooks", "pre-push");
    const marker = "# task-bot pre-push";
    const script = `#!/bin/sh\n${marker}\nwhile read local_ref local_sha remote_ref remote_sha; do\n  case "$remote_ref" in\n    refs/heads/main|refs/heads/master)\n      echo "Task Bot: main/master par direct push block hai. finish_task se PR banao." >&2\n      exit 1;;\n  esac\ndone\nexit 0\n`;
    if (fs.existsSync(hookPath) && !fs.readFileSync(hookPath, "utf8").includes(marker)) {
      done.push("pre-push hook: koi aur hook pehle se hai — manually merge karna hoga (.git/hooks/pre-push)");
    } else {
      fs.writeFileSync(hookPath, script);
      try { fs.chmodSync(hookPath, 0o755); } catch {}
      done.push("pre-push hook: main/master par direct git push ab block");
    }

    if (test_command) {
      const cfgPath = path.join(root, ".taskbot.json");
      const cfg = projectConfig(root);
      cfg.test_command = test_command;
      fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
      done.push(`.taskbot.json: test_command = ${test_command} (finish_task isay chala kar hi PR banayega)`);
    }

    const giPath = path.join(root, ".gitignore");
    let gi = "";
    try { gi = fs.readFileSync(giPath, "utf8"); } catch {}
    const adds = ["CLAUDE.local.md", ".taskbot.json"].filter((x) => !gi.split(/\r?\n/).includes(x));
    if (adds.length) {
      fs.writeFileSync(giPath, (gi ? gi.replace(/\n*$/, "\n") : "") + adds.join("\n") + "\n");
      done.push(".gitignore: " + adds.join(", ") + " add");
    } else done.push(".gitignore: pehle se theek");

    return text("✅ Project setup:\n- " + done.join("\n- "));
  }
);

await server.connect(new StdioServerTransport());
