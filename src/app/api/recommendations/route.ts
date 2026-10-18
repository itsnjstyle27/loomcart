import { z } from "zod";
import { route, parseQuery, json } from "@/server/http/route";
import { getEventSubject } from "@/server/http/identity";
import { getRecommendations } from "@/server/personalization/recommendation.service";

/**
 * GET /api/recommendations?surface=HOME&anchor=<productId>&limit=8
 * Returns cards with a human-readable reason and the request id needed for impression/click
 * tracking. Internal scores are deliberately not exposed.
 */
export const GET = route(async (request) => {
  const query = parseQuery(
    request,
    z.object({
      surface: z.enum(["HOME", "PRODUCT", "CART", "ACCOUNT"]).default("HOME"),
      anchor: z.uuid().optional(),
      limit: z.coerce.number().int().min(1).max(16).default(8),
    }),
  );
  const set = await getRecommendations({ surface: query.surface, subject: await getEventSubject(), anchorProductIds: query.anchor ? [query.anchor] : [], limit: query.limit });
  return json({
    requestId: set.requestId,
    algorithmVersion: set.algorithmVersion,
    personalized: set.personalized,
    items: set.items.map((item) => ({ position: item.position, reason: item.reason, explanation: item.explanation, product: item.product })),
  });
});
