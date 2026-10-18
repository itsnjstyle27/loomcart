import { route, parseJson, json } from "@/server/http/route";
import { addToCart, getCart } from "@/server/cart/cart.service";
import { getCartOwner, getEventSubject, writeGuestCartToken } from "@/server/http/identity";
import { enforceRateLimit, policies, clientAddress } from "@/server/security/rate-limit";
import { z } from "zod";

/** GET /api/cart: the caller's priced, stock-validated cart. */
export const GET = route(async () => json(await getCart(await getCartOwner())));

/** POST /api/cart: add a variant. The body never contains a price. */
export const POST = route(async (request) => {
  await enforceRateLimit(policies.cart, clientAddress(request.headers));
  const body = await parseJson(request, z.record(z.string(), z.unknown()));
  const [owner, subject] = await Promise.all([getCartOwner(), getEventSubject()]);
  const result = await addToCart(owner, body, subject);
  if (result.guestToken) await writeGuestCartToken(result.guestToken);
  return json(result.cart, { status: 201 });
});
