/**
 * Operate the background job queue from a shell (cron hosts, one-off maintenance, debugging).
 *
 *   pnpm jobs:run                                   # drain every due job once
 *   pnpm jobs:run maintenance.reconcile-payments    # enqueue a job now, then drain
 *   pnpm jobs:run payment.reconcile '{"paymentId":"…"}'
 *
 * Jobs go through the same queue as production (enqueue → claim with SKIP LOCKED → handler →
 * retry with backoff), so running this alongside app instances is safe.
 */
import "dotenv/config";
import { prisma } from "@/server/db/client";
import { enqueueJob, jobPayloads, type JobName } from "@/server/jobs/queue";
import { runDueJobs } from "@/server/jobs/worker";

function isJobName(value: string): value is JobName {
  return Object.hasOwn(jobPayloads, value);
}

async function main() {
  const [name, rawPayload = "{}"] = process.argv.slice(2);
  if (name) {
    if (!isJobName(name)) throw new Error(`Unknown job "${name}". Known jobs: ${Object.keys(jobPayloads).join(", ")}`);
    const payload: unknown = JSON.parse(rawPayload);
    // Payload is validated against the job's zod schema inside enqueueJob.
    await enqueueJob(prisma, name, payload as never, { dedupeKey: `manual:${name}:${Date.now()}` });
    console.log(`enqueued ${name}`);
  }
  const result = await runDueJobs({ limit: 200, workerId: `cli-${process.pid}` });
  console.log(`processed ${result.processed} job(s), ${result.failed} failed`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    await prisma.$disconnect();
    process.exit(1);
  });
