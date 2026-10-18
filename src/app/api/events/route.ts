import { z } from "zod";
import { route, parseJson, json } from "@/server/http/route";
import { getEventSubject } from "@/server/http/identity";
import { recordEvent, trackEngagement } from "@/server/events/event.service";
import { recordClick, recordImpressions } from "@/server/personalization/recommendation-tracking.service";
import { enforceRateLimit, policies, clientAddress } from "@/server/security/rate-limit";
import { prisma } from "@/server/db/client";
import { logger } from "@/server/observability/logger";

/**
 * POST /api/events: batched client behaviour beacons (≤20 per request).
 *
 * Only browsing signals are accepted. Cart/wishlist/purchase events are rejected by the
 * schema: those are recorded server-side by the services that perform the action, so a
 * client cannot forge high-weight signals. Each event is validated individually; a bad one
 * is dropped without failing the batch.
 */
const uuid = z.uuid();
const event = z.discriminatedUnion("type", [
  z.object({ type: z.literal("PRODUCT_CLICK"), productId: uuid, source: z.string().max(40).optional() }),
  z.object({ type: z.literal("SEARCH"), query: z.string().trim().min(1).max(100), resultCount: z.number().int().min(0).max(100_000).optional() }),
  z.object({ type: z.literal("CATEGORY_VIEW"), categorySlug: z.string().regex(/^[a-z0-9-]{1,120}$/) }),
  z.object({ type: z.literal("BRAND_VIEW"), brandSlug: z.string().regex(/^[a-z0-9-]{1,120}$/) }),
  z.object({ type: z.literal("RECOMMENDATION_IMPRESSION"), requestId: uuid, productIds: z.array(uuid).min(1).max(24) }),
  z.object({ type: z.literal("RECOMMENDATION_CLICK"), requestId: uuid, productId: uuid }),
  z.object({ type: z.literal("ENGAGEMENT"), eventId: uuid, dwellMs: z.number().int().min(0).max(86_400_000) }),
]);
const batch = z.object({ events: z.array(z.unknown()).min(1).max(20) });
const log = logger.child("events.api");

export const POST = route(async (request) => {
  await enforceRateLimit(policies.events, clientAddress(request.headers));
  const { events } = await parseJson(request, batch, 32 * 1024);
  const subject = await getEventSubject();
  let accepted = 0;

  for (const raw of events) {
    const parsed = event.safeParse(raw);
    if (!parsed.success) continue;
    const item = parsed.data;
    try {
      switch (item.type) {
        case "PRODUCT_CLICK":
          await recordEvent({ type: "PRODUCT_CLICK", subject, productId: item.productId, metadata: { source: item.source ?? null } });
          break;
        case "SEARCH":
          await recordEvent({ type: "SEARCH", subject, metadata: { query: item.query.toLowerCase(), resultCount: item.resultCount ?? null } });
          break;
        case "CATEGORY_VIEW": {
          const category = await prisma.category.findUnique({ where: { slug: item.categorySlug }, select: { id: true } });
          if (category) await recordEvent({ type: "CATEGORY_VIEW", subject, categoryId: category.id });
          break;
        }
        case "BRAND_VIEW": {
          const brand = await prisma.brand.findUnique({ where: { slug: item.brandSlug }, select: { id: true } });
          if (brand) await recordEvent({ type: "BRAND_VIEW", subject, brandId: brand.id });
          break;
        }
        case "RECOMMENDATION_IMPRESSION":
          await recordImpressions(subject, item.requestId, item.productIds);
          break;
        case "RECOMMENDATION_CLICK":
          await recordClick(subject, item.requestId, item.productId);
          break;
        case "ENGAGEMENT":
          await trackEngagement(subject, item.eventId, item.dwellMs);
          break;
      }
      accepted += 1;
    } catch (error) {
      log.warn("event dropped", { type: item.type, error });
    }
  }
  return json({ accepted }, { status: 202 });
});
