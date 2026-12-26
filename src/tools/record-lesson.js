import { z } from "zod";
import { MAX_FILES, MAX_LESSON, MAX_NOTE, MAX_PER_TASK, lessonKey } from "../domain/lessons.js";
import { BotError } from "../errors.js";
import { LessonEvidence } from "../models/index.js";
import { branchTip } from "../git/branch.js";
import { lessonName, lessonText, recordLesson } from "../services/lessons.js";
import { writer } from "../services/memory.js";
import { pickTask, projectDir, taskNumber } from "./common.js";

export const name = "record_lesson";
export const config = {
  description:
    "Is task se seekhi hui baat poore project ke liye likho, taake agle tasks mein wahi ghalti na ho. Sirf wo jo is task mein WAQAI hua: andaza ya aam mashwara nahi. Fail ho kar pass hone wale checks, hal shuda blockers aur root_cause/fix memory entries bot khud uthata hai, wo dobara mat likho. Dikhaya gaya sabaq (L4) dobara sach nikla to same_as: 4 do.",
  inputSchema: z.strictObject({
    project_dir: projectDir,
    task: taskNumber.optional(),
    lesson: z.string().trim().min(1).max(MAX_LESSON).optional().describe("Sabaq ek do jumlon mein. Code, secrets ya customer data NAHI"),
    same_as: z.number().int().min(1).optional().describe("Pehle se maujood sabaq ka number jo is task mein bhi sach nikla (lesson ki jagah)"),
    evidence: z.string().trim().min(1).max(MAX_NOTE).describe("Is task mein kya hua jis se ye pata chala"),
    files: z.array(z.string().trim().min(1).max(200)).max(MAX_FILES).default([]).describe("Jin files se talluq hai, repo-root se"),
  }),
};

export async function handler({ project_dir, task: number, lesson: input, same_as, evidence, files }, meta) {
  if (Boolean(input) === Boolean(same_as)) throw new BotError("INPUT_INVALID", "lesson ya same_as mein se ek do.");
  const { repo, task } = await pickTask({ project_dir, task: number }, meta);
  const { text, notes } = same_as ? { notes: [] } : lessonText(input);
  if ((await LessonEvidence.countDocuments({ task: task._id, source: "agent" })) >= MAX_PER_TASK)
    throw new BotError("TOO_MANY_LESSONS", `Is task se ${MAX_PER_TASK} sabaq likhe ja chuke hain. Sirf wahi likho jo agle tasks ke kaam aaye.`);
  const { lesson, added } = await recordLesson(task, {
    source: "agent", ref: same_as ? `L${same_as}` : lessonKey(text), text, same: same_as, note: evidence, writer: writer(meta),
    files: files.map((f) => f.replace(/\\/g, "/").replace(/^\.\//, "")), commit: (await branchTip(repo.root, task.branch))?.commit,
  });
  const isNew = added && lesson.seen === 1;
  return {
    text: [
      !added ? `Ye sabaq is task se pehle hi likha hua hai: ${lessonName(lesson)}` : isNew ? `✅ Sabaq ${lessonName(lesson)} save ho gaya` : `✅ ${lessonName(lesson)} pehle se tha, ab ${lesson.repeats} tasks mein dekha gaya`,
      ...(lesson.status === "archived" ? ["- Note: user ne ye sabaq archive kiya hua hai, is liye agents ko nahi dikhega"] : []),
      ...notes.map((n) => `- Note: ${n}`),
    ].join("\n"),
    data: { lesson: lesson.number, added, new: isNew, seen_in_tasks: lesson.repeats, status: lesson.status, notes },
  };
}
