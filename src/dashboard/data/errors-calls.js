// Failed tool calls. The audit log keeps the error code only, never the message.
import { z } from "zod";
import { AgentSession, AuditLog } from "../../models/index.js";
import { clean } from "../../reports/text.js";
import { describe, emptyPage, iso, MAX_MS, MAX_ROWS, pageOf, paging, parse, projectFilter, scope } from "./errors-common.js";

const days = z.coerce.number().int().min(1).max(90).default(30);

// Only agents have a session; dashboard, webhook and Discord entries do not.
const failedCalls = (projects, p) => ({
  project: { $in: projects }, created_at: { $gte: new Date(Date.now() - p.days * 86_400_000) }, ok: false, session: { $type: "string" },
});

export const failureCodesParams = z.strictObject({ ...paging, ...projectFilter, days });

// One row per error code, the most frequent first. truncated: only the newest MAX_ROWS failures were counted.
export async function listFailureCodes(ctx, params) {
  const p = parse(failureCodesParams, params);
  const projects = scope(ctx, p.project);
  if (!projects.length) return { ...emptyPage(p), calls: 0, days: p.days };
  const rows = await AuditLog.aggregate([
    { $match: failedCalls(projects, p) },
    { $sort: { created_at: -1 } },
    { $limit: MAX_ROWS + 1 },
    { $group: { _id: { code: "$code", action: "$action" }, calls: { $sum: 1 }, last_at: { $max: "$created_at" } } },
    { $sort: { calls: -1, "_id.action": 1 } },
  ]).option({ maxTimeMS: MAX_MS });

  const codes = new Map();
  let calls = 0;
  for (const r of rows) {
    const code = r._id.code ?? null;
    const c = codes.get(code) || { code: code && clean(code, 60), calls: 0, last_at: r.last_at, tools: [] };
    c.calls += r.calls;
    if (r.last_at > c.last_at) c.last_at = r.last_at;
    c.tools.push({ tool: clean(r._id.action, 60), calls: r.calls });
    codes.set(code, c);
    calls += r.calls;
  }
  const all = [...codes.values()].sort((a, b) => b.calls - a.calls || b.last_at - a.last_at || String(a.code).localeCompare(String(b.code)));
  return {
    items: all.slice((p.page - 1) * p.pageSize, p.page * p.pageSize).map((c) => ({ ...c, last_at: iso(c.last_at) })),
    total: all.length, page: p.page, pageSize: p.pageSize, truncated: calls > MAX_ROWS, calls: Math.min(calls, MAX_ROWS), days: p.days,
  };
}

export const failedCallsParams = z.strictObject({ ...paging, ...projectFilter, days, code: z.string().regex(/^[A-Z][A-Z0-9_]{0,59}$/).optional() });

// The single calls behind a code, newest first.
export async function listFailedCalls(ctx, params) {
  const p = parse(failedCallsParams, params);
  const projects = scope(ctx, p.project);
  if (!projects.length) return { ...emptyPage(p), days: p.days };
  const { rows, ...page } = await pageOf(AuditLog, { ...failedCalls(projects, p), ...(p.code && { code: p.code }) }, p,
    { sort: { created_at: -1 }, select: "project task action code session duration_ms created_at" });
  const [about, sessions] = await Promise.all([
    describe(rows, projects),
    AgentSession.find({ _id: { $in: [...new Set(rows.map((r) => r.session))] } }).select("client").lean(),
  ]);
  const client = new Map(sessions.map((s) => [s._id, clean(s.client, 60)]));
  return {
    items: rows.map((r) => ({
      id: String(r._id), ...about(r), tool: clean(r.action, 60), code: r.code ? clean(r.code, 60) : null,
      client: client.get(r.session) ?? null, duration_ms: r.duration_ms ?? null, at: iso(r.created_at),
    })),
    ...page, days: p.days,
  };
}
