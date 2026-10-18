import { randomUUID } from "node:crypto";
import { prisma } from "@/server/db/client";
import { jobPayloads, jobLogger as log, type JobName } from "@/server/jobs/queue";
import { reportError } from "@/server/observability/logger";

type ClaimedJob = { id: string; name: string; payload: unknown; attempts: number; maxAttempts: number };
type Handler = (payload: never) => Promise<void>;

/** Handlers are loaded lazily so the queue module has no import cycle with the services. */
const handlers: Record<JobName, () => Promise<Handler>> = {
  "email.send": async () => (await import("@/server/notifications/notification.service")).deliverEmailJob as Handler,
  "profile.rebuild": async () => (await import("@/server/personalization/preference.service")).rebuildProfileJob as Handler,
  "payment.reconcile": async () => (await import("@/server/payments/payment.service")).reconcilePaymentJob as Handler,
  "maintenance.expire-reservations": async () => (await import("@/server/orders/order.service")).expireStaleReservations as Handler,
  "maintenance.reconcile-payments": async () => (await import("@/server/payments/payment.service")).reconcileStalePayments as Handler,
  "maintenance.recompute-popularity": async () => (await import("@/server/catalog/popularity.service")).recomputePopularity as Handler,
  "maintenance.cleanup": async () => (await import("@/server/jobs/cleanup")).cleanupExpiredData as Handler,
};

const LOCK_TIMEOUT_MINUTES = 10;

/** Exponential backoff with a ceiling: 30s, 1m, 2m, 4m … capped at 30 minutes. */
export function backoffMs(attempt: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempt - 1), 30 * 60_000);
}

async function claim(limit: number, workerId: string): Promise<ClaimedJob[]> {
  // Recover jobs whose worker died mid-flight.
  await prisma.$executeRaw`
    UPDATE "Job" SET status = 'PENDING', "lockedAt" = NULL, "lockedBy" = NULL
    WHERE status = 'RUNNING' AND "lockedAt" < now() - make_interval(mins => ${LOCK_TIMEOUT_MINUTES})`;

  return prisma.$queryRaw<ClaimedJob[]>`
    UPDATE "Job" SET status = 'RUNNING', "lockedAt" = now(), "lockedBy" = ${workerId}, attempts = attempts + 1, "updatedAt" = now()
    WHERE id IN (
      SELECT id FROM "Job"
      WHERE status = 'PENDING' AND "runAt" <= now()
      ORDER BY "runAt"
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, name, payload, attempts, "maxAttempts"`;
}

async function execute(job: ClaimedJob): Promise<boolean> {
  const name = job.name as JobName;
  const loader = handlers[name];
  try {
    if (!loader) throw new Error(`No handler registered for job "${job.name}"`);
    const payload = jobPayloads[name].parse(job.payload);
    const handler = await loader();
    await handler(payload as never);
    await prisma.job.update({
      where: { id: job.id },
      // Dedupe keys are kept: they always encode a time window (see EnqueueOptions), so they
      // collapse duplicates inside that window and never block future work.
      data: { status: "SUCCEEDED", completedAt: new Date(), lockedAt: null, lockedBy: null, lastError: null },
    });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const dead = job.attempts >= job.maxAttempts;
    await prisma.job.update({
      where: { id: job.id },
      data: {
        status: dead ? "DEAD" : "PENDING",
        runAt: new Date(Date.now() + backoffMs(job.attempts)),
        lockedAt: null,
        lockedBy: null,
        lastError: message.slice(0, 1_000),
      },
    });
    if (dead) reportError(error, { jobId: job.id, job: job.name, attempts: job.attempts });
    else log.warn("job failed; will retry", { jobId: job.id, job: job.name, attempt: job.attempts, error: message });
    return false;
  }
}

export async function runDueJobs(options: { limit?: number; workerId?: string } = {}): Promise<{ processed: number; failed: number }> {
  const workerId = options.workerId ?? `worker-${process.pid}-${randomUUID().slice(0, 8)}`;
  const jobs = await claim(options.limit ?? 20, workerId);
  let failed = 0;
  for (const job of jobs) {
    if (!(await execute(job))) failed += 1;
  }
  if (jobs.length > 0) log.info("jobs processed", { processed: jobs.length, failed });
  return { processed: jobs.length, failed };
}
