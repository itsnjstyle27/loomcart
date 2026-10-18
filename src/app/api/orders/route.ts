import { z } from "zod";
import { route, parseQuery, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { listOrdersForUser } from "@/server/orders/order.service";

/** GET /api/orders?page= — the caller's orders (summaries). */
export const GET = route(async (request) => {
  const user = await requireUser();
  const { page } = parseQuery(request, z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) }));
  return json(await listOrdersForUser(user.id, page));
});
