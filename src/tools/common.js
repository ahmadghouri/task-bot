import { z } from "zod";

export const projectDir = z.string().optional()
  .describe("Project repo ka path (na do to current directory auto-detect; repo-root khud nikal leta hai)");
