import { prisma } from "@/server/db/client";
import { enqueueJob, jobLogger as log, type JobName } from "@/server/jobs/queue";
import { runDueJobs } from "@/server/jobs/worker";

/**
 * Recurring maintenance. Each tick enqueues periodic jobs with a time-bucketed dedupe key
 * (so N app instances still enqueue each one once per bucket) and drains due jobs.
 *
 * Driven by:
 *  - JOB_SCHEDULER=inline: an interval started from instrumentation.ts (dev, single node).
 *  - JOB_SCHEDULER=external: POST /api/cron/tick from Vercel Cron, Kubernetes CronJob, etc.
 */
const recurring: { name: JobName; everyMs: number }[] = [
  { name: "maintenance.expire-reservations", everyMs: 60_000 },
  { name: "maintenance.reconcile-payments", everyMs: 5 * 60_000 },
  { name: "maintenance.recompute-popularity", everyMs: 60 * 60_000 },
  { name: "maintenance.cleanup", everyMs: 6 * 60 * 60_000 },
];

export async function schedulerTick(now = Date.now()) {
  for (const job of recurring) {
    const bucket = Math.floor(now / job.everyMs);
    await enqueueJob(prisma, job.name, {}, { dedupeKey: `${job.name}:${bucket}`, maxAttempts: 3 });
  }
  return runDueJobs({ limit: 50 });
}

const globalForScheduler = globalThis as unknown as { __loomcartScheduler?: NodeJS.Timeout };

export function startInlineScheduler(intervalMs = 30_000) {
  if (globalForScheduler.__loomcartScheduler) return;
  const tick = () => {
    schedulerTick().catch((error: unknown) => log.warn("scheduler tick failed", { error }));
  };
  globalForScheduler.__loomcartScheduler = setInterval(tick, intervalMs);
  globalForScheduler.__loomcartScheduler.unref();
  setTimeout(tick, 5_000).unref();
  log.info("inline job scheduler started", { intervalMs });
}
