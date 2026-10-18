import { after } from "next/server";
import { z } from "zod";
import type { Db } from "@/server/db/client";
import { prisma } from "@/server/db/client";
import { logger } from "@/server/observability/logger";

/**
 * Durable background jobs on PostgreSQL (transactional outbox).
 *
 * `enqueueJob(tx, …)` inside the same transaction as a business write means the job exists
 * if and only if the write committed: an order can never be marked PAID without its
 * confirmation email being queued. Workers claim with FOR UPDATE SKIP LOCKED (see worker.ts),
 * which is the same primitive pg-boss/graphile-worker use; swapping in BullMQ later only
 * changes this module and the worker, not callers.
 */
export const jobPayloads = {
  "email.send": z.object({
    template: z.string(),
    to: z.email(),
    data: z.record(z.string(), z.unknown()),
  }),
  "profile.rebuild": z.object({ userId: z.uuid() }),
  "payment.reconcile": z.object({ paymentId: z.uuid() }),
  "maintenance.expire-reservations": z.object({}),
  "maintenance.reconcile-payments": z.object({}),
  "maintenance.recompute-popularity": z.object({}),
  "maintenance.cleanup": z.object({}),
} as const;

export type JobName = keyof typeof jobPayloads;
export type JobPayload<N extends JobName> = z.infer<(typeof jobPayloads)[N]>;

export type EnqueueOptions = {
  runAt?: Date;
  /**
   * Collapses duplicate work. Always include a time window in the key (e.g.
   * `profile.rebuild:<userId>:<minute>`): keys are unique for the life of the row.
   */
  dedupeKey?: string;
  maxAttempts?: number;
};

/** Time-bucket helper for dedupe keys. */
export function windowKey(windowMs: number, now = Date.now()): number {
  return Math.floor(now / windowMs);
}

const log = logger.child("jobs");

export async function enqueueJob<N extends JobName>(db: Db, name: N, payload: JobPayload<N>, options: EnqueueOptions = {}): Promise<void> {
  const parsed = jobPayloads[name].parse(payload);
  // ON CONFLICT DO NOTHING rather than catching a unique violation: inside a transaction a
  // failed INSERT would abort the caller's whole transaction.
  await db.job.createMany({
    data: [
      {
        name,
        payload: parsed as object,
        runAt: options.runAt ?? new Date(),
        maxAttempts: options.maxAttempts ?? 5,
        dedupeKey: options.dedupeKey ?? null,
      },
    ],
    skipDuplicates: true,
  });
}

/**
 * Process due jobs right after the current response is sent (Next `after()`), so local
 * development and single-instance deployments need no separate worker. Outside a request
 * scope (scripts, tests) this is a no-op; the scheduler or `pnpm jobs:run` drains instead.
 */
export function kickJobs(): void {
  if (process.env.JOB_SCHEDULER === "external" || process.env.NODE_ENV === "test") return;
  try {
    after(async () => {
      const { runDueJobs } = await import("@/server/jobs/worker");
      await runDueJobs({ limit: 20 });
    });
  } catch {
    // Not inside a request scope.
  }
}

export async function enqueueAndKick<N extends JobName>(name: N, payload: JobPayload<N>, options?: EnqueueOptions) {
  await enqueueJob(prisma, name, payload, options);
  kickJobs();
}

export { log as jobLogger };
