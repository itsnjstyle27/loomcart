import { z } from "zod";
import { route, parseJson, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { cancelOrderForCustomer } from "@/server/orders/order.service";

/** POST /api/orders/:orderNumber/cancel { reason } — before dispatch only; paid orders are refunded. */
export const POST = route<{ orderNumber: string }>(async (request, { params }) => {
  const user = await requireUser();
  const { orderNumber } = await params;
  const { reason } = await parseJson(request, z.object({ reason: z.string().trim().max(300).default("") }));
  return json(await cancelOrderForCustomer(user.id, orderNumber, reason));
});
