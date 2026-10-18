import { z } from "zod";
import { route, parseJson, json } from "@/server/http/route";
import { applyCoupon, removeCoupon } from "@/server/cart/cart.service";
import { getCartOwner } from "@/server/http/identity";
import { enforceRateLimit, policies, clientAddress } from "@/server/security/rate-limit";

/** POST /api/cart/coupon { code }: validated server-side; the discount is computed by the pricing engine. */
export const POST = route(async (request) => {
  await enforceRateLimit(policies.cart, `coupon:${clientAddress(request.headers)}`);
  const { code } = await parseJson(request, z.object({ code: z.string().trim().min(1).max(40) }));
  return json(await applyCoupon(await getCartOwner(), code));
});

export const DELETE = route(async () => json(await removeCoupon(await getCartOwner())));
