import { z } from "zod";
import { route, parseJson, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { addToWishlist, getWishlist } from "@/server/wishlist/wishlist.service";
import { getEventSubject } from "@/server/http/identity";

/** GET /api/wishlist: account wishlist with live availability. (Guests keep ids client-side.) */
export const GET = route(async () => {
  const user = await requireUser();
  return json(await getWishlist(user.id));
});

/** POST /api/wishlist { productId } → updated id list */
export const POST = route(async (request) => {
  const user = await requireUser();
  const { productId } = await parseJson(request, z.object({ productId: z.uuid() }));
  return json(await addToWishlist(user.id, productId, await getEventSubject()), { status: 201 });
});
