import { z } from "zod";
import { route, parseQuery, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { previewCheckout } from "@/server/checkout/checkout.service";

/** GET /api/checkout/preview?shipping=EXPRESS — authoritative totals for the review step. */
export const GET = route(async (request) => {
  const user = await requireUser();
  const { shipping } = parseQuery(request, z.object({ shipping: z.string().max(40).optional() }));
  const { cart, priced } = await previewCheckout(user.id, shipping);
  return json({
    cart,
    totals: priced
      ? { subtotalMinor: priced.subtotalMinor, discountMinor: priced.discountMinor, shippingMinor: priced.shippingMinor, taxMinor: priced.taxMinor, totalMinor: priced.totalMinor, coupon: priced.coupon }
      : null,
  });
});
