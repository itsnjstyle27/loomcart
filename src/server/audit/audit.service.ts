import type { Prisma } from "@/generated/prisma/client";
import { prisma, type Db } from "@/server/db/client";
import { redact } from "@/server/observability/logger";

/**
 * Admin audit trail: who changed what, when, from which request. Written inside the same
 * transaction as the change it describes, so the trail can never disagree with the data.
 */
export async function audit(
  db: Db,
  entry: { actorUserId: string | null; action: string; entityType: string; entityId?: string | null; changes?: Record<string, unknown>; requestId?: string | null },
) {
  await db.auditLog.create({
    data: {
      actorUserId: entry.actorUserId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      requestId: entry.requestId ?? null,
      changes: entry.changes ? (redact(entry.changes) as Prisma.InputJsonValue) : undefined,
    },
  });
}

export async function listAuditLog(input: { page?: number; entityType?: string } = {}) {
  const take = 40;
  const page = Math.max(1, input.page ?? 1);
  const where = input.entityType ? { entityType: input.entityType } : {};
  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * take,
      take,
      include: { actor: { select: { name: true, email: true } } },
    }),
    prisma.auditLog.count({ where }),
  ]);
  return { rows, total, page, pageCount: Math.max(1, Math.ceil(total / take)) };
}
