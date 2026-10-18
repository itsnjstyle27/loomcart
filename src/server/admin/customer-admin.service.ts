import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { UserStatus } from "@/generated/prisma/enums";
import { prisma, transaction } from "@/server/db/client";
import { audit } from "@/server/audit/audit.service";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { statusLabels } from "@/server/orders/order-state";
import { getProfileSummary } from "@/server/personalization/preference.service";
import { confidence } from "@/server/personalization/profile";

/**
 * Customer administration. Reads never select credential columns; the only write is
 * suspension, which also revokes every live session so it takes effect immediately.
 */

export async function listCustomers(input: { q?: string; status?: UserStatus; page?: number }) {
  const take = 25;
  const page = Math.max(1, input.page ?? 1);
  const where: Prisma.UserWhereInput = {
    role: "CUSTOMER",
    deletedAt: null,
    ...(input.status ? { status: input.status } : {}),
    ...(input.q ? { OR: [{ email: { contains: input.q.toLowerCase() } }, { name: { contains: input.q, mode: "insensitive" } }] } : {}),
  };
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * take,
      take,
      select: { id: true, name: true, email: true, status: true, createdAt: true, lastLoginAt: true, emailVerifiedAt: true },
    }),
    prisma.user.count({ where }),
  ]);
  const ids = users.map((user) => user.id);
  const spend = ids.length
    ? await prisma.order.groupBy({ by: ["userId"], where: { userId: { in: ids }, paidAt: { not: null } }, _sum: { totalMinor: true }, _count: { _all: true }, _max: { paidAt: true } })
    : [];
  const spendById = new Map(spend.map((row) => [row.userId, row]));
  return {
    customers: users.map((user) => {
      const stats = spendById.get(user.id);
      return {
        ...user,
        createdAt: user.createdAt.toISOString(),
        lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
        verified: Boolean(user.emailVerifiedAt),
        orders: stats?._count._all ?? 0,
        lifetimeValueMinor: stats?._sum.totalMinor ?? 0,
        lastOrderAt: stats?._max.paidAt?.toISOString() ?? null,
      };
    }),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / take)),
  };
}

export async function getCustomerDetail(id: string) {
  const user = await prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      status: true,
      createdAt: true,
      lastLoginAt: true,
      emailVerifiedAt: true,
      addresses: { orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { id: true, label: true, fullName: true, line1: true, line2: true, city: true, state: true, postalCode: true, phone: true, isDefault: true } },
      _count: { select: { wishlistItems: true, reviews: true, recentlyViewed: true } },
    },
  });
  if (!user) throw new NotFoundError("Customer");
  const [orders, totals, activeSessions, profile, recentEvents] = await Promise.all([
    prisma.order.findMany({
      where: { userId: id },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, orderNumber: true, status: true, totalMinor: true, createdAt: true, items: { select: { quantity: true } } },
    }),
    prisma.order.aggregate({ where: { userId: id, paidAt: { not: null } }, _sum: { totalMinor: true }, _count: { _all: true } }),
    prisma.session.count({ where: { userId: id, expiresAt: { gt: new Date() } } }),
    getProfileSummary(id),
    prisma.userEvent.findMany({
      where: { userId: id },
      orderBy: { occurredAt: "desc" },
      take: 12,
      select: { id: true, type: true, occurredAt: true, metadata: true, product: { select: { name: true, slug: true } } },
    }),
  ]);
  const paidOrders = totals._count._all;
  const lifetimeValueMinor = totals._sum.totalMinor ?? 0;
  return {
    ...user,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    activeSessions,
    stats: { paidOrders, lifetimeValueMinor, averageOrderMinor: paidOrders ? Math.round(lifetimeValueMinor / paidOrders) : 0, wishlist: user._count.wishlistItems, reviews: user._count.reviews, recentlyViewed: user._count.recentlyViewed },
    orders: orders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      statusLabel: statusLabels[order.status],
      totalMinor: order.totalMinor,
      createdAt: order.createdAt.toISOString(),
      itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
    })),
    profile: profile
      ? {
          topCategories: profile.topCategories,
          topBrands: profile.topBrands,
          topStyles: profile.topStyles,
          topColors: profile.topColors,
          topSizes: profile.topSizes,
          priceCenterMinor: profile.priceCenterMinor,
          eventCount: profile.eventCount,
          confidence: confidence(profile),
          updatedAt: profile.updatedAt.toISOString(),
        }
      : null,
    recentEvents: recentEvents.map((event) => ({
      id: event.id,
      type: event.type,
      occurredAt: event.occurredAt.toISOString(),
      product: event.product,
      query: event.type === "SEARCH" && event.metadata && typeof event.metadata === "object" && "query" in event.metadata ? String((event.metadata as { query: unknown }).query).slice(0, 80) : null,
    })),
  };
}

export type CustomerDetail = Awaited<ReturnType<typeof getCustomerDetail>>;

export async function setCustomerStatus(input: { customerId: string; status: UserStatus; reason: string; actorUserId: string; requestId?: string }) {
  const reason = input.reason.trim();
  if (input.status === "SUSPENDED" && reason.length < 5) throw new ValidationError("Give a short reason for the suspension.", { reason: ["Required (at least 5 characters)."] });
  if (input.customerId === input.actorUserId) throw new ConflictError("You cannot change the status of your own account.");
  await transaction(async (tx) => {
    const user = await tx.user.findFirst({ where: { id: input.customerId, deletedAt: null }, select: { role: true, status: true } });
    if (!user) throw new NotFoundError("Customer");
    if (user.role !== "CUSTOMER") throw new ConflictError("Staff accounts are managed separately.");
    if (user.status === input.status) return;
    await tx.user.update({ where: { id: input.customerId }, data: { status: input.status } });
    const revoked = input.status === "SUSPENDED" ? (await tx.session.deleteMany({ where: { userId: input.customerId } })).count : 0;
    await audit(tx, {
      actorUserId: input.actorUserId,
      action: input.status === "SUSPENDED" ? "customer.suspend" : "customer.reinstate",
      entityType: "User",
      entityId: input.customerId,
      requestId: input.requestId,
      changes: { from: user.status, to: input.status, reason: reason.slice(0, 300), sessionsRevoked: revoked },
    });
  });
}
