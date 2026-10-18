import { z } from "zod";
import { route, parseJson, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { createPaymentSession } from "@/server/payments/payment.service";
import { enforceRateLimit, policies } from "@/server/security/rate-limit";

/**
 * POST /api/payments/create-order { orderId } — creates (or reuses) the gateway order for a
 * PENDING_PAYMENT order owned by the caller. Returns only what Checkout needs: the
 * publishable key, provider order id and the server-computed amount.
 */
export const POST = route(async (request) => {
  const user = await requireUser();
  await enforceRateLimit(policies.payment, user.id);
  const { orderId } = await parseJson(request, z.object({ orderId: z.uuid() }));
  return json(await createPaymentSession(user.id, orderId));
});
