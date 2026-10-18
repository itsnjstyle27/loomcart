import { prisma } from "@/server/db/client";
import { logger } from "@/server/observability/logger";

/**
 * Housekeeping: expired sessions and one-time tokens, abandoned guest carts, and finished
 * jobs / webhook rows past their retention window. Raw UserEvents are kept (they are the
 * source of truth for profiles and analytics); at scale they would be partitioned by month.
 */
const log = logger.child("cleanup");

export async function cleanupExpiredData(): Promise<void> {
  const now = new Date();
  const days = (n: number) => new Date(now.getTime() - n * 86_400_000);
  const [sessions, verify, reset, carts, jobs, webhooks] = await Promise.all([
    prisma.session.deleteMany({ where: { expiresAt: { lt: now } } }),
    prisma.emailVerificationToken.deleteMany({ where: { expiresAt: { lt: days(7) } } }),
    prisma.passwordResetToken.deleteMany({ where: { expiresAt: { lt: days(7) } } }),
    prisma.cart.deleteMany({ where: { userId: null, OR: [{ status: { not: "ACTIVE" } }, { updatedAt: { lt: days(30) } }] } }),
    prisma.job.deleteMany({ where: { status: { in: ["SUCCEEDED", "DEAD"] }, updatedAt: { lt: days(14) } } }),
    prisma.webhookEvent.deleteMany({ where: { status: { in: ["PROCESSED", "IGNORED"] }, receivedAt: { lt: days(90) } } }),
  ]);
  log.info("cleanup complete", {
    sessions: sessions.count,
    tokens: verify.count + reset.count,
    guestCarts: carts.count,
    jobs: jobs.count,
    webhooks: webhooks.count,
  });
}
