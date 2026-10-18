import { z } from "zod";
import { route, parseQuery, json } from "@/server/http/route";
import { getListing, getProductCards } from "@/server/catalog/catalog.queries";
import { parseListingParams } from "@/shared/listing";
import { enforceRateLimit, policies, clientAddress } from "@/server/security/rate-limit";

/**
 * GET /api/products — public catalogue API.
 *   ?ids=a,b,c           cards in the given order (guest wishlist, integrations)
 *   ?q=&category=&…      the same filters as the /products page (see shared/listing.ts)
 */
export const GET = route(async (request) => {
  await enforceRateLimit(policies.search, clientAddress(request.headers));
  const { ids } = parseQuery(request, z.looseObject({ ids: z.string().max(4_000).optional() }));
  if (ids) {
    const list = ids.split(",").filter((id) => z.uuid().safeParse(id).success).slice(0, 100);
    return json({ items: await getProductCards(list) }, { headers: { "cache-control": "public, max-age=60, stale-while-revalidate=300" } });
  }
  const listing = await getListing(parseListingParams(request.nextUrl.searchParams));
  return json(listing, { headers: { "cache-control": "public, max-age=60, stale-while-revalidate=300" } });
});
