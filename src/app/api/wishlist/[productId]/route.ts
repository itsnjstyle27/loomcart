import { z } from "zod";
import { route, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { removeFromWishlist } from "@/server/wishlist/wishlist.service";
import { getEventSubject } from "@/server/http/identity";
import { ValidationError } from "@/server/errors";

/** DELETE /api/wishlist/:productId → updated id list */
export const DELETE = route<{ productId: string }>(async (_request, { params }) => {
  const user = await requireUser();
  const { productId } = await params;
  if (!z.uuid().safeParse(productId).success) throw new ValidationError("Invalid product.");
  return json(await removeFromWishlist(user.id, productId, await getEventSubject()));
});
