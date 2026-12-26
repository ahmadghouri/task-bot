// Runs the previews of this PC: starts them, watches them, ends them with everything they started, and cleans up after a
// supervisor that crashed. Its own process (preview-server.js), so a preview's traffic and output never reach the dashboard's.
import { randomUUID } from "node:crypto";
import os from "node:os";
import { setting } from "../env.js";
import { BotError } from "../errors.js";
import { Project } from "../models/index.js";
import { redact } from "../redact.js";
import { abandoned, announce, expireRequests, finishPreview, needAttention, renewPreview, requested, takeOver, takePreview, taskOf, updatePreview } from "../services/previews.js";
import { sleep } from "../util.js";
import { SETUP_MINUTES } from "./config.js";
import { baseEnvironment, secretsOf, serviceCommand } from "./environment.js";
import { openGateway } from "./gateway.js";
import { assertStartable, buildPreviewPlan, folderState, serviceFolder } from "./plan.js";
import { startService, waitReady } from "./service.js";
import * as share from "./share.js";
import { answers, endTree, freePort, listeners, openToNetwork, snapshot } from "./tree.js";

const MINUTE = 60_000;
const HOLD_MS = 5 * MINUTE; // longer than ending the processes of one preview can take
const DB_MS = 15_000; // a call that hangs must not hold up the end of a preview
const TUNNEL = "public link";
// Ends that are nobody's mistake.
const STOPS = { STOP_REQUESTED: "Band karne ka kaha gaya.", IDLE: "Kaafi dair kisi ne istemal nahi kiya.", MAX_TIME: "Zyada se zyada waqt poora ho gaya.", TASK_ENDED: "Task ya PR khatam ho gaya.", SUPERVISOR_CLOSED: "Dashboard band hua." };

export function firstPort() {
  const text = setting("PREVIEW_PORT").trim();
  if (!text) return 4791;
  if (!/^\d{4,5}$/.test(text) || Number(text) < 1024 || Number(text) > 65_000) throw new BotError("PREVIEW_CONFIG_INVALID", "PREVIEW_PORT 1024 se 65000 tak ka number hona chahiye.");
  return Number(text);
}

async function soon(job) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Database ne waqt par jawab nahi diya")), DB_MS); });
  try {
    return await Promise.race([job, late]);
  } finally {
    clearTimeout(timer);
  }
}

export function createSupervisor(options = {}) {
  const o = { pollMs: 1000, beatMs: 5000, leaseMs: 30_000, lookMs: 30_000, saveMs: 2 * MINUTE, minute: MINUTE, host: os.hostname(), addresses: undefined, log: console.log, ...options };
  const id = randomUUID();
  const active = new Map(); // preview id -> { stop, done }
  let closing = false;
  let wake;
  let main;
  let lastError = "";

  const say = (text) => o.log(redact(text));
  const complain = (e) => {
    if (e.message !== lastError) say(`⚠️ preview: ${e.message}`);
    lastError = e.message;
  };

  // The database may be away for a while. If it stays away, recovery does this later.
  async function saved(job) {
    for (const until = Date.now() + o.saveMs; ; ) {
      try {
        return await soon(job());
      } catch (e) {
        if (Date.now() >= until) throw e;
        complain(e);
        await sleep(Math.min(1000, o.beatMs));
      }
    }
  }

  function carry(doc) {
    let why; // the first reason to end it counts
    let fire;
    const stopping = new Promise((r) => { fire = r; });
    const stop = (code, message) => { why ??= { code, message }; fire(); };
    const box = { stop, done: null };
    active.set(String(doc._id), box);
    box.done = live(doc, { stop, stopping, reason: () => why })
      .catch(complain)
      .finally(() => active.delete(String(doc._id)));
  }

  async function live(doc, { stop, stopping, reason }) {
    const services = []; // { service, port } in the order they were started
    const stopped = () => Boolean(reason());
    let gateway, port, plan, phone = false, over = false;
    let beatTimer, beating, guard;
    let coming = null; // a service that is being started: its PID must be in every write from now on
    let limits = null; // set once it runs
    let nextLook = Date.now() + o.lookMs;
    const rows = () => [
      ...services.map(({ service: s, port: at }) => ({ name: s.name, port: at, pid: s.pid, pid_started_at: s.startedAt, known: s.known, output: s.output() })),
      ...(coming ? [coming] : []),
    ];
    // One write at a time, so an older list of services cannot arrive after a newer one.
    let writes = Promise.resolve();
    const put = (set = {}, renew = false) => {
      const next = writes.catch(() => {}).then(async () => {
        const all = { services: rows(), ...set };
        const now = await soon(renew ? renewPreview(doc._id, id, o.leaseMs, all) : updatePreview(doc._id, id, all));
        if (!now) stop("LEASE_LOST", "Kisi aur process ne ye preview sambhal liya.");
        return now;
      });
      writes = next;
      return next;
    };
    // Another supervisor may take over once the lease runs out, so this one has to act before. Fires also when a call hangs.
    const armGuard = () => {
      clearTimeout(guard);
      guard = setTimeout(() => stop("DB_LOST", "Database se rabta toot gaya."), o.leaseMs * 0.7);
    };

    async function look() {
      const found = await snapshot(services.map((x) => x.service));
      found?.forEach((known, i) => { services[i].service.known = known; });
    }

    // Slow (it asks Windows and git), so the heartbeat does not wait for it.
    let looking, folder;
    function lookAgain() {
      if (!limits || looking || Date.now() < nextLook) return;
      nextLook = Date.now() + o.lookMs;
      looking = Promise.all([look(), folderState(plan.dir).then((s) => { folder = s; })]).catch(() => {}).finally(() => { looking = undefined; });
    }

    const beat = async () => {
      try {
        lookAgain();
        const saw = await put({ ...(gateway && { last_used_at: new Date(gateway.lastUsed()) }), ...(folder && { now: folder }) }, true);
        if (over || !saw) return;
        armGuard();
        if (saw.stop_requested) stop("STOP_REQUESTED");
        const task = await soon(taskOf(doc.task));
        if (!task?.active || ["MERGED", "CLOSED"].includes(task.pr_state)) stop("TASK_ENDED");
      } catch (e) {
        complain(e);
      }
      if (limits && Date.now() - gateway.lastUsed() >= limits.idle) stop("IDLE");
      if (limits && Date.now() >= limits.end) stop("MAX_TIME");
      if (!over) beatTimer = setTimeout(() => { beating = beat(); }, o.beatMs);
    };
    async function launch({ name, port: at, secrets, ...more }) {
      try {
        const service = await startService({
          name, secrets, ...more,
          save: async ({ pid, startedAt }) => {
            coming = { name, port: at, pid, pid_started_at: startedAt };
            await put();
            if (stopped()) throw new BotError(reason().code, "stopped");
          },
        });
        services.push({ service, port: at });
        return service;
      } finally {
        coming = null;
      }
    }

    async function start() {
      const [task, project] = await soon(Promise.all([taskOf(doc.task), Project.findById(doc.project).lean()]));
      plan = task && project && (await buildPreviewPlan(task, project));
      if (!plan) throw new BotError("PREVIEW_NOT_CONFIGURED", "Preview ki setting nahi mili.");
      assertStartable(task, plan);
      if (plan.hash !== doc.hash) throw new BotError("PREVIEW_CHANGED", "Start karne ke baad commit ya setting badal gayi. Dobara dekh kar start karein.");
      if (doc.public && !plan.config.allow_public) throw new BotError("PREVIEW_PUBLIC_OFF", "Is project mein public link ki ijazat nahi.");
      const { config, fileValues } = plan;
      const secrets = secretsOf({ ...fileValues, ...Object.assign({}, ...config.services.map((s) => s.env)) });

      port = firstPort() + doc.slot - 1;
      const origin = `http://${plan.label}.localhost:${port}`;
      const ports = {};
      for (const s of config.services) ports[s.name] = await freePort();
      const shared = { ports, origin, fileValues };

      if (config.setup) {
        await put({ phase: "setup" });
        const setup = await launch({ name: "setup", cwd: plan.dir, secrets, ...serviceCommand({ command: config.setup }, shared) });
        const limit = Date.now() + SETUP_MINUTES * o.minute;
        const code = await Promise.race([setup.exited, stopping.then(() => null), sleepUntil(limit, () => !setup.running() || stopped())]);
        if (stopped()) return;
        if (code !== 0) throw new BotError("PREVIEW_SETUP_FAILED", code === undefined ? `Setup ${SETUP_MINUTES} minute mein mukammal nahi hua.` : `Setup command fail hui (exit code ${code}). Neeche us ka log dekhein.`);
        if (!(await setup.end())) throw new BotError("PREVIEW_SETUP_FAILED", "Setup ka koi process band nahi hua.");
        services.length = 0; // its log is only of interest when it failed
      }

      await put({ phase: "services" });
      const until = Date.now() + config.ready_seconds * 1000;
      const targets = [];
      for (const s of config.services) {
        if (stopped()) return;
        const service = await launch({ name: s.name, port: ports[s.name], cwd: serviceFolder(plan.dir, s.cwd), secrets, ...serviceCommand(s, shared) });
        service.exited.then((code) => stop("PREVIEW_SERVICE_EXITED", `${s.name} khud band ho gaya (exit code ${code}). Neeche us ka log dekhein.`));
      }
      await Promise.all(config.services.map(async (s) => {
        const host = await waitReady({ port: ports[s.name], ready: s.ready }, { until, stopped });
        if (!host && !stopped()) stop("PREVIEW_NOT_READY", `${s.name} ne ${config.ready_seconds} second mein ${s.ready ?? "/"} par jawab nahi diya. Kya ye port \${PORT} istemal karta hai?`);
        targets.push({ port: ports[s.name], host, path: s.path });
      }));
      if (stopped()) return;
      await look();
      for (const { service, port: p } of services) {
        const pids = await listeners(p);
        const own = [service.pid, ...service.known.map((k) => k.pid)];
        if (pids?.length && service.known.length && !pids.some((x) => own.includes(x))) throw new BotError("PREVIEW_PORT_TAKEN", `Port ${p} par ${service.name} ke bajaye koi aur program sun raha hai. Dobara start karein.`);
        if (await openToNetwork(p, o.addresses)) throw new BotError("PREVIEW_EXPOSED", `${service.name} poore network par khul raha tha, is liye band kar diya. Command mein us ka host 127.0.0.1 karein.`);
      }

      gateway = await openGateway({ port, origin, services: targets });
      await put({ phase: "links", port });
      const urls = { local: origin };
      const notes = [];
      if (doc.phone) {
        try {
          const outer = await share.phoneOrigin(port);
          phone = true; // from here on it has to be closed again
          await share.openPhone(port);
          gateway.allow(outer);
          urls.phone = outer;
        } catch (e) {
          notes.push(`Phone ka link nahi bana: ${e.message}`);
        }
      }
      if (doc.public) {
        const { command, first } = share.cloudflared();
        const tunnel = await launch({ name: TUNNEL, cwd: os.tmpdir(), command, args: [...first, ...share.tunnelArgs(port)], env: baseEnvironment() });
        const outer = await share.tunnelOrigin(tunnel, { until: Date.now() + MINUTE, stopped });
        if (stopped()) return;
        if (!outer) throw new BotError("PREVIEW_TUNNEL_FAILED", "cloudflared ne public link nahi diya. Neeche us ka log dekhein.");
        tunnel.exited.then(() => stop("PREVIEW_TUNNEL_FAILED", "Public link wala program (cloudflared) band ho gaya."));
        gateway.allow(outer);
        urls.public = outer;
        await look();
      }
      const end = new Date(Date.now() + config.max_minutes * o.minute);
      if (urls.public && task.pr_url && task.pr_state !== "CLOSED") await share.commentOnPr(task.pr_url, plan.dir, { origin: urls.public, head: plan.head, until: end }).catch((e) => notes.push(e.message));
      limits = { idle: config.idle_minutes * o.minute, end: end.getTime() };
      await put({ state: "running", ready_at: new Date(), expires_at: end, urls, now: { head: plan.head, dirty: false }, ...(notes.length && { note: redact(notes.join(" ")).slice(0, 500) }) });
      if (stopped()) return;
      const { public: open, phone: mobile } = urls;
      await announce(doc.task, { state: "running", sha: plan.head, ...((open || mobile) && { url: open || mobile }) }, `Preview shuru: commit ${plan.head.slice(0, 7)}`).catch(complain);
      say(`🟢 Preview ${plan.label}: ${origin}`);
    }

    beatTimer = setTimeout(() => { beating = beat(); }, o.beatMs);
    armGuard();
    try {
      await start();
      if (!stopped()) await stopping;
    } catch (e) {
      if (!(e instanceof BotError)) complain(e);
      stop(e instanceof BotError ? e.code : "PREVIEW_ERROR", e.message);
    }

    // From here on everything has to go, whatever fails on the way.
    over = true;
    clearTimeout(beatTimer);
    clearTimeout(guard);
    const hold = setInterval(() => renewPreview(doc._id, id, o.leaseMs).catch(complain), o.leaseMs / 3);
    try {
      const { code, message } = reason();
      const left = await cleanUp({ gateway, services, phone, port });
      clearTimeout(beatTimer);
      const log = rows();
      if (left.length) {
        await saved(() => needAttention(doc._id, id, attentionText(left), { services: log }));
        return;
      }
      const failed = !Object.hasOwn(STOPS, code);
      const done = await saved(() => finishPreview(doc._id, id, failed ? "failed" : "stopped", { code, message: message ?? STOPS[code], services: log.map(({ name, port, output }) => ({ name, port, output })) }));
      if (done) await saved(() => announce(doc.task, null, `Preview band: ${message ?? STOPS[code]}`));
      say(`⚪ Preview ${plan?.label ?? doc._id}: ${code}`);
    } finally {
      clearInterval(hold);
    }
  }

  const sleepUntil = async (end, ready) => { while (Date.now() < end && !ready()) await sleep(200); };
  const attentionText = (left) => `Ye band nahi ho saka: ${left.join(", ")}. Khud dobara koshish hoti rahegi; warna Task Manager mein band karein.`;

  // -> what is still there
  async function cleanUp({ gateway, services, phone, port }) {
    const left = [];
    await gateway?.close().catch(complain);
    if (phone) await share.closePhone(port).catch((e) => { left.push(`Tailscale ka port ${port}`); complain(e); });
    const ends = await Promise.all(services.map(({ service }) => service.end().catch((e) => { complain(e); return false; })));
    ends.forEach((gone, i) => { if (!gone) left.push(`${services[i].service.name} (PID ${services[i].service.pid})`); });
    return left;
  }

  // The supervisor of this preview is gone. Its launchers normally ended by themselves; this makes sure of it.
  async function recover(doc) {
    const owner = `recover:${id}`;
    const taken = await takeOver(doc._id, owner, HOLD_MS);
    if (!taken) return;
    const left = [];
    if (taken.phone && taken.port) await share.closePhone(taken.port).catch((e) => { left.push(`Tailscale ka port ${taken.port}`); complain(e); });
    for (const s of taken.services ?? []) {
      if (!s.pid) continue;
      const gone = await endTree({ pid: s.pid, startedAt: s.pid_started_at, known: s.known }).catch((e) => { complain(e); return false; });
      if (!gone) left.push(`${s.name} (PID ${s.pid})`);
      else if (s.port && (await answers(s.port))) say(`⚠️ preview: port ${s.port} (${s.name}) par ab bhi kuch sun raha hai, shayad koi aur program.`);
    }
    if (left.length) return void (await needAttention(taken._id, owner, attentionText(left)));
    const byOwner = taken.stop_requested;
    const message = byOwner ? STOPS.STOP_REQUESTED : "Preview chalane wala process achanak band hua tha. Sab saaf kar diya, dobara start karein.";
    await finishPreview(taken._id, owner, byOwner ? "stopped" : "failed", { code: byOwner ? "STOP_REQUESTED" : "SUPERVISOR_DIED", message, services: (taken.services ?? []).map(({ name, port, output }) => ({ name, port, output })) });
    await announce(taken.task, null, `Preview band: ${message}`).catch(complain);
  }

  async function round() {
    await expireRequests(o.host);
    for (const doc of await abandoned(o.host)) if (!active.has(String(doc._id))) await recover(doc);
    for (const doc of await requested(o.host)) {
      if (closing) return;
      const taken = await takePreview(doc._id, id, o.leaseMs);
      if (taken) carry(taken);
    }
  }

  async function work() {
    while (!closing) {
      try {
        await round();
        lastError = "";
      } catch (e) {
        complain(e);
      }
      if (!closing) await new Promise((r) => { wake = r; setTimeout(r, o.pollMs); });
    }
  }

  return {
    round,
    start: () => (main = work()),
    // Ends every preview. Resolves when all of it is gone.
    async stop() {
      closing = true;
      wake?.();
      await main;
      await Promise.all([...active.values()].map((b) => { b.stop("SUPERVISOR_CLOSED"); return b.done; }));
    },
  };
}
