// Entry point for the MCP tools and the command line.
import { connectDb } from "../db/connection.js";
import { openProject } from "../services/projects.js";
import { syncMerged } from "../sync.js";
import { collectReport } from "./collect.js";
import { formatReport } from "./format.js";
import { periodFor } from "./period.js";

export async function runReport(kind, { project_dir, date, all_projects }, meta = {}) {
  const period = periodFor(kind, { date });
  let projects;
  if (all_projects) await connectDb();
  else {
    const ctx = await openProject(project_dir, meta);
    if (period.end > new Date()) await syncMerged(ctx); // a PR merged on GitHub may not be recorded yet
    projects = [ctx.project._id];
  }
  return formatReport(await collectReport({ period, projects }));
}
