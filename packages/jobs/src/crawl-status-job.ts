import { z } from "zod";
import { defineJob } from "./define-job";

const crawlStatusInspectSchema = z.object({
  runId: z.string().uuid(),
  projectId: z.string().uuid(),
  userId: z.string(),
  maxChecks: z.number().int().min(1).max(1000).default(200),
  staleAfterDays: z.number().int().min(0).max(90).default(7),
});

export const crawlStatusInspectJob = defineJob("crawl_status_inspect_job", crawlStatusInspectSchema, {
  expireInSeconds: 2 * 60 * 60,
});
