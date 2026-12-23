import { z } from "zod";
import { runReport } from "../reports/index.js";
import { projectDir } from "./common.js";

const inputs = (date) => ({
  project_dir: projectDir,
  date: z.string().optional().describe(date),
  all_projects: z.boolean().default(false).describe("True = database ke sab projects, project_dir ki zarurat nahi"),
});
const ABOUT = "Client ya team ko bhejne ke qabil English Markdown: completed, in progress, pending, blocked (wajah ke saath), PRs, merged, tests, duration. Jaisa mile waisa hi dikhao, apni taraf se numbers na daalo.";

export const daily = {
  name: "get_daily_report",
  config: { description: `Ek din ki report. ${ABOUT}`, inputSchema: inputs("YYYY-MM-DD (na do to aaj)") },
  handler: (input, meta) => runReport("daily", input, meta),
};
export const weekly = {
  name: "get_weekly_report",
  config: { description: `Somwar se itwar tak ek hafte ki report. ${ABOUT}`, inputSchema: inputs("Us hafte ka koi bhi din, YYYY-MM-DD (na do to ye hafta)") },
  handler: (input, meta) => runReport("weekly", input, meta),
};
