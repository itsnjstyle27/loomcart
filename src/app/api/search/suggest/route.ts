import { z } from "zod";
import { route, parseQuery, json } from "@/server/http/route";
import { getSearchProvider } from "@/server/catalog/search";
import { enforceRateLimit, policies, clientAddress } from "@/server/security/rate-limit";

/** GET /api/search/suggest?q= : type-ahead products, categories and brands. */
export const GET = route(async (request) => {
  await enforceRateLimit(policies.search, clientAddress(request.headers));
  const { q } = parseQuery(request, z.object({ q: z.string().trim().max(100).default("") }));
  const suggestions = await getSearchProvider().suggest(q, { limit: 6 });
  return json({ suggestions }, { headers: { "cache-control": "private, max-age=30" } });
});
