import "server-only";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/server/db/client";
import { lowStockVariants } from "@/server/inventory/inventory.service";
import { statusLabels } from "@/server/orders/order-state";
import { compareRates, percentChange, rate, type RateComparison } from "@/server/admin/stats";
import { unsplashUrl } from "@/shared/images";
import type { OrderStatusDTO } from "@/shared/types/commerce";

/**
 * Back-office analytics. Everything is computed from the transactional tables with indexed,
 * range-bounded aggregate queries (Order.paidAt, UserEvent(type, occurredAt),
 * RecommendationImpression(algorithmVersion|surface, createdAt)). At larger scale these move
 * to a nightly rollup table or a warehouse; the page contracts below would not change.
 *
 * Days are bucketed in the store's time zone (IST) so "today" matches the merchant's day.
 */
export const STORE_TIME_ZONE = "Asia/Kolkata";
const IST_OFFSET_MS = 330 * 60_000;
const DAY = 86_400_000;

export const rangeSchema = z.enum(["7d", "30d", "90d"]).catch("30d");
export type AnalyticsRange = z.infer<typeof rangeSchema>;
export const rangeLabels: Record<AnalyticsRange, string> = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days" };

type Window = { from: Date; to: Date; previousFrom: Date; days: string[] };

/** Current window = the last N store-days including today; previous = the N days before it. */
export function windowFor(range: AnalyticsRange, now = Date.now()): Window {
  const days = Number.parseInt(range, 10);
  const startOfTodayIst = Math.floor((now + IST_OFFSET_MS) / DAY) * DAY - IST_OFFSET_MS;
  const from = new Date(startOfTodayIst - (days - 1) * DAY);
  const to = new Date(now);
  const previousFrom = new Date(from.getTime() - days * DAY);
  const keys = Array.from({ length: days }, (_, index) => new Date(from.getTime() + index * DAY + IST_OFFSET_MS).toISOString().slice(0, 10));
  return { from, to, previousFrom, days: keys };
}

/** Columns are `timestamp(3)` holding UTC; compare against explicit UTC literals. */
const ts = (date: Date) => Prisma.sql`(${date.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
const istDay = (column: string) => Prisma.raw(`to_char((${column} AT TIME ZONE 'UTC') AT TIME ZONE '${STORE_TIME_ZONE}', 'YYYY-MM-DD')`);
const num = (value: bigint | number | null | undefined) => Number(value ?? 0);

// ─── Store dashboard ───────────────────────────────────────────────────────────────────────

export type Kpi = { value: number; previous: number; change: number | null };

type SalesTotals = { orders: number; gross: bigint | null; buyers: number };

async function salesTotals(from: Date, to: Date) {
  const [row] = await prisma.$queryRaw<SalesTotals[]>`
    SELECT COUNT(*)::int AS orders, SUM("totalMinor")::bigint AS gross, COUNT(DISTINCT "userId")::int AS buyers
    FROM "Order" WHERE "paidAt" >= ${ts(from)} AND "paidAt" < ${ts(to)}`;
  const refunded = await prisma.refund.aggregate({ where: { status: "PROCESSED", processedAt: { gte: from, lt: to } }, _sum: { amountMinor: true } });
  const gross = num(row?.gross);
  const orders = row?.orders ?? 0;
  return { orders, gross, net: gross - (refunded._sum.amountMinor ?? 0), refunds: refunded._sum.amountMinor ?? 0, aov: orders ? Math.round(gross / orders) : 0, buyers: row?.buyers ?? 0 };
}

async function funnelTotals(from: Date, to: Date) {
  const [row] = await prisma.$queryRaw<{ viewers: number; carters: number; purchasers: number }[]>`
    SELECT COUNT(DISTINCT "sessionId") FILTER (WHERE type = 'PRODUCT_VIEW')::int AS viewers,
           COUNT(DISTINCT "sessionId") FILTER (WHERE type = 'CART_ADD')::int AS carters,
           COUNT(DISTINCT "sessionId") FILTER (WHERE type = 'PURCHASE')::int AS purchasers
    FROM "UserEvent"
    WHERE type IN ('PRODUCT_VIEW', 'CART_ADD', 'PURCHASE') AND "occurredAt" >= ${ts(from)} AND "occurredAt" < ${ts(to)}`;
  return { viewers: row?.viewers ?? 0, carters: row?.carters ?? 0, purchasers: row?.purchasers ?? 0 };
}

function kpi(value: number, previous: number): Kpi {
  return { value, previous, change: percentChange(value, previous) };
}

export async function getDashboard(range: AnalyticsRange) {
  const window = windowFor(range);
  const [current, previous, funnel, previousFunnel, newCustomers, previousNewCustomers, daily, topProducts, statusCounts, lowStock, lowStockCount, recentOrders] = await Promise.all([
    salesTotals(window.from, window.to),
    salesTotals(window.previousFrom, window.from),
    funnelTotals(window.from, window.to),
    funnelTotals(window.previousFrom, window.from),
    prisma.user.count({ where: { role: "CUSTOMER", deletedAt: null, createdAt: { gte: window.from, lt: window.to } } }),
    prisma.user.count({ where: { role: "CUSTOMER", deletedAt: null, createdAt: { gte: window.previousFrom, lt: window.from } } }),
    prisma.$queryRaw<{ day: string; revenue: bigint; orders: number }[]>`
      SELECT ${istDay('"paidAt"')} AS day, SUM("totalMinor")::bigint AS revenue, COUNT(*)::int AS orders
      FROM "Order" WHERE "paidAt" >= ${ts(window.from)} AND "paidAt" < ${ts(window.to)}
      GROUP BY 1`,
    prisma.$queryRaw<{ productId: string; name: string; slug: string; brand: string; image: string | null; units: number; revenue: bigint }[]>`
      SELECT oi."productId", MAX(oi."productName") AS name, MAX(oi."productSlug") AS slug, MAX(oi."brandName") AS brand,
             MAX(oi."imageUrl") AS image, SUM(oi.quantity)::int AS units, SUM(oi."lineTotalMinor")::bigint AS revenue
      FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId"
      WHERE o."paidAt" >= ${ts(window.from)} AND o."paidAt" < ${ts(window.to)}
      GROUP BY oi."productId" ORDER BY revenue DESC LIMIT 8`,
    prisma.order.groupBy({ by: ["status"], _count: { _all: true } }),
    lowStockVariants(8),
    prisma.$queryRaw<{ count: number }[]>`
      SELECT COUNT(*)::int AS count FROM "ProductVariant" v JOIN "Product" p ON p.id = v."productId"
      WHERE v."isActive" AND p.status = 'ACTIVE' AND v."stockQuantity" - v."reservedQuantity" <= v."lowStockThreshold"`,
    prisma.order.findMany({
      where: { status: { not: "PENDING_PAYMENT" } },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, orderNumber: true, status: true, totalMinor: true, customerName: true, createdAt: true },
    }),
  ]);

  const productIds = topProducts.map((row) => row.productId);
  const engagement = productIds.length
    ? await prisma.$queryRaw<{ productId: string; views: number; carts: number }[]>`
        SELECT "productId", COUNT(*) FILTER (WHERE type = 'PRODUCT_VIEW')::int AS views, COUNT(*) FILTER (WHERE type = 'CART_ADD')::int AS carts
        FROM "UserEvent"
        WHERE "productId" = ANY(${productIds}::uuid[]) AND type IN ('PRODUCT_VIEW', 'CART_ADD') AND "occurredAt" >= ${ts(window.from)} AND "occurredAt" < ${ts(window.to)}
        GROUP BY 1`
    : [];
  const engagementById = new Map(engagement.map((row) => [row.productId, row]));
  const dailyByKey = new Map(daily.map((row) => [row.day, row]));
  const counts = Object.fromEntries(statusCounts.map((row) => [row.status, row._count._all])) as Partial<Record<OrderStatusDTO, number>>;

  return {
    range,
    from: window.from.toISOString(),
    kpis: {
      netRevenue: kpi(current.net, previous.net),
      orders: kpi(current.orders, previous.orders),
      aov: kpi(current.aov, previous.aov),
      newCustomers: kpi(newCustomers, previousNewCustomers),
      cartRate: kpi(rate(funnel.carters, funnel.viewers), rate(previousFunnel.carters, previousFunnel.viewers)),
    },
    refundsMinor: current.refunds,
    grossMinor: current.gross,
    funnel,
    series: window.days.map((day) => ({ day, revenueMinor: num(dailyByKey.get(day)?.revenue), orders: dailyByKey.get(day)?.orders ?? 0 })),
    topProducts: topProducts.map((row) => {
      const stats = engagementById.get(row.productId);
      return {
        productId: row.productId,
        name: row.name,
        slug: row.slug,
        brand: row.brand,
        image: row.image ? unsplashUrl(row.image) : null,
        units: row.units,
        revenueMinor: num(row.revenue),
        views: stats?.views ?? 0,
        cartRate: rate(stats?.carts ?? 0, stats?.views ?? 0),
      };
    }),
    attention: {
      toFulfil: (counts.PAID ?? 0) + (counts.PROCESSING ?? 0),
      inTransit: counts.SHIPPED ?? 0,
      refundsPending: counts.REFUND_PENDING ?? 0,
      awaitingPayment: counts.PENDING_PAYMENT ?? 0,
      lowStock: lowStockCount[0]?.count ?? lowStock.length,
    },
    lowStock: lowStock.map((variant) => ({ ...variant, available: variant.stockQuantity - variant.reservedQuantity })),
    recentOrders: recentOrders.map((order) => ({ ...order, statusLabel: statusLabels[order.status], createdAt: order.createdAt.toISOString() })),
  };
}

export type Dashboard = Awaited<ReturnType<typeof getDashboard>>;

// ─── Recommendation analytics ──────────────────────────────────────────────────────────────

type FunnelRow = { key: string; requests: number; impressions: number; clicks: number; carts: number; purchases: number; revenue: bigint | null };

export type RecommendationFunnel = {
  key: string;
  requests: number;
  impressions: number;
  clicks: number;
  carts: number;
  purchases: number;
  revenueMinor: number;
  ctr: number;
  cartRate: number;
  conversionRate: number;
  revenuePerThousand: number;
};

function toFunnel(row: FunnelRow): RecommendationFunnel {
  const revenueMinor = num(row.revenue);
  return {
    key: row.key,
    requests: row.requests,
    impressions: row.impressions,
    clicks: row.clicks,
    carts: row.carts,
    purchases: row.purchases,
    revenueMinor,
    ctr: rate(row.clicks, row.impressions),
    cartRate: rate(row.carts, row.impressions),
    conversionRate: rate(row.purchases, row.impressions),
    revenuePerThousand: Math.round(rate(revenueMinor, row.impressions) * 1000),
  };
}

const groupColumns = { algorithm: '"algorithmVersion"', surface: "surface::text", reason: "reason::text", total: "'all'" } as const;

async function funnelBy(dimension: keyof typeof groupColumns, from: Date, to: Date) {
  const column = Prisma.raw(groupColumns[dimension]);
  const rows = await prisma.$queryRaw<FunnelRow[]>`
    SELECT ${column} AS key,
           COUNT(DISTINCT "requestId")::int AS requests,
           COUNT(*)::int AS impressions,
           COUNT("clickedAt")::int AS clicks,
           COUNT("addedToCartAt")::int AS carts,
           COUNT("purchasedAt")::int AS purchases,
           SUM("revenueMinor")::bigint AS revenue
    FROM "RecommendationImpression"
    WHERE "createdAt" >= ${ts(from)} AND "createdAt" < ${ts(to)}
    GROUP BY 1 ORDER BY impressions DESC`;
  return rows.map(toFunnel);
}

export const CONTROL_ALGORITHM = "popularity-v1";

export async function getRecommendationAnalytics(range: AnalyticsRange) {
  const window = windowFor(range);
  const [totals, previousTotals, byAlgorithm, bySurface, byReason, daily, byPosition, topProducts, coverage, profiles] = await Promise.all([
    funnelBy("total", window.from, window.to),
    funnelBy("total", window.previousFrom, window.from),
    funnelBy("algorithm", window.from, window.to),
    funnelBy("surface", window.from, window.to),
    funnelBy("reason", window.from, window.to),
    prisma.$queryRaw<{ day: string; algorithm: string; impressions: number; clicks: number }[]>`
      SELECT ${istDay('"createdAt"')} AS day, "algorithmVersion" AS algorithm, COUNT(*)::int AS impressions, COUNT("clickedAt")::int AS clicks
      FROM "RecommendationImpression" WHERE "createdAt" >= ${ts(window.from)} AND "createdAt" < ${ts(window.to)}
      GROUP BY 1, 2`,
    prisma.$queryRaw<{ position: number; impressions: number; clicks: number }[]>`
      SELECT position, COUNT(*)::int AS impressions, COUNT("clickedAt")::int AS clicks
      FROM "RecommendationImpression" WHERE "createdAt" >= ${ts(window.from)} AND "createdAt" < ${ts(window.to)} AND position <= 8
      GROUP BY 1 ORDER BY 1`,
    prisma.$queryRaw<{ productId: string; name: string; slug: string; image: string | null; impressions: number; clicks: number; purchases: number; revenue: bigint | null }[]>`
      SELECT ri."productId", p.name, p.slug,
             (SELECT url FROM "ProductImage" i WHERE i."productId" = p.id ORDER BY i."sortOrder" LIMIT 1) AS image,
             COUNT(*)::int AS impressions, COUNT(ri."clickedAt")::int AS clicks, COUNT(ri."purchasedAt")::int AS purchases, SUM(ri."revenueMinor")::bigint AS revenue
      FROM "RecommendationImpression" ri JOIN "Product" p ON p.id = ri."productId"
      WHERE ri."createdAt" >= ${ts(window.from)} AND ri."createdAt" < ${ts(window.to)}
      GROUP BY ri."productId", p.id ORDER BY clicks DESC, impressions DESC LIMIT 10`,
    prisma.$queryRaw<{ recommended: number; catalog: number }[]>`
      SELECT (SELECT COUNT(DISTINCT "productId") FROM "RecommendationImpression" WHERE "createdAt" >= ${ts(window.from)} AND "createdAt" < ${ts(window.to)})::int AS recommended,
             (SELECT COUNT(*) FROM "Product" WHERE status = 'ACTIVE')::int AS catalog`,
    prisma.userPreferenceProfile.aggregate({ _count: { _all: true }, _avg: { eventCount: true } }),
  ]);

  const total = totals[0] ?? toFunnel({ key: "all", requests: 0, impressions: 0, clicks: 0, carts: 0, purchases: 0, revenue: 0n });
  const previous = previousTotals[0] ?? toFunnel({ key: "all", requests: 0, impressions: 0, clicks: 0, carts: 0, purchases: 0, revenue: 0n });
  const control = byAlgorithm.find((row) => row.key === CONTROL_ALGORITHM);
  const experiments = byAlgorithm
    .filter((row) => row.key !== CONTROL_ALGORITHM && control)
    .map((row) => ({
      algorithm: row.key,
      control: CONTROL_ALGORITHM,
      ctr: compareRates({ successes: row.clicks, trials: row.impressions }, { successes: control!.clicks, trials: control!.impressions }),
      conversion: compareRates({ successes: row.purchases, trials: row.impressions }, { successes: control!.purchases, trials: control!.impressions }),
    })) satisfies { algorithm: string; control: string; ctr: RateComparison; conversion: RateComparison }[];

  // Daily CTR per algorithm, zero-filled; a day with no impressions has no rate (null), not 0%.
  const algorithms = byAlgorithm.map((row) => row.key);
  const dailyKey = new Map(daily.map((row) => [`${row.day}|${row.algorithm}`, row]));
  const ctrSeries = algorithms.map((algorithm) => ({
    key: algorithm,
    points: window.days.map((day) => {
      const row = dailyKey.get(`${day}|${algorithm}`);
      return { day, impressions: row?.impressions ?? 0, clicks: row?.clicks ?? 0, ctr: row && row.impressions > 0 ? row.clicks / row.impressions : null };
    }),
  }));

  return {
    range,
    totals: total,
    change: {
      impressions: percentChange(total.impressions, previous.impressions),
      ctr: percentChange(total.ctr, previous.ctr),
      cartRate: percentChange(total.cartRate, previous.cartRate),
      conversionRate: percentChange(total.conversionRate, previous.conversionRate),
      revenueMinor: percentChange(total.revenueMinor, previous.revenueMinor),
    },
    byAlgorithm,
    bySurface,
    byReason,
    experiments,
    ctrSeries,
    byPosition: byPosition.map((row) => ({ position: row.position, impressions: row.impressions, clicks: row.clicks, ctr: rate(row.clicks, row.impressions) })),
    topProducts: topProducts.map((row) => ({
      productId: row.productId,
      name: row.name,
      slug: row.slug,
      image: row.image ? unsplashUrl(row.image) : null,
      impressions: row.impressions,
      clicks: row.clicks,
      purchases: row.purchases,
      ctr: rate(row.clicks, row.impressions),
      revenueMinor: num(row.revenue),
    })),
    coverage: { recommended: coverage[0]?.recommended ?? 0, catalog: coverage[0]?.catalog ?? 0, share: rate(coverage[0]?.recommended ?? 0, coverage[0]?.catalog ?? 0) },
    profiles: { count: profiles._count._all, averageEvents: Math.round(profiles._avg.eventCount ?? 0) },
  };
}

export type RecommendationAnalytics = Awaited<ReturnType<typeof getRecommendationAnalytics>>;
