import { z } from "zod";
import { route, parseJson, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { placeOrder } from "@/server/checkout/checkout.service";
import { ValidationError } from "@/server/errors";
import { enforceRateLimit, policies } from "@/server/security/rate-limit";

/**
 * POST /api/checkout — place an order from the signed-in user's server-side cart.
 * Body: { addressId, shippingMethod }. Header: Idempotency-Key (required); a retried request
 * with the same key returns the same order instead of creating a second one.
 * Prices, discounts, shipping and tax are computed server-side; none are accepted from the client.
 */
export const POST = route(async (request) => {
  const user = await requireUser();
  await enforceRateLimit(policies.checkout, user.id);
  const checkoutKey = request.headers.get("idempotency-key");
  if (!checkoutKey) throw new ValidationError("Missing Idempotency-Key header.");
  const body = await parseJson(request, z.object({ addressId: z.string(), shippingMethod: z.string() }));
  const order = await placeOrder(user.id, { ...body, checkoutKey }, { email: user.email, name: user.name });
  return json(order, { status: order.reused ? 200 : 201 });
});
