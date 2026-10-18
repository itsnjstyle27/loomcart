import { z } from "zod";
import { route, parseJson, json } from "@/server/http/route";
import { removeItem, updateQuantity } from "@/server/cart/cart.service";
import { getCartOwner, getEventSubject } from "@/server/http/identity";
import { ValidationError } from "@/server/errors";

const idSchema = z.uuid();

/** PATCH /api/cart/items/:id  { quantity } (0 removes). Ownership is enforced by the service. */
export const PATCH = route<{ id: string }>(async (request, { params }) => {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) throw new ValidationError("Invalid item.");
  const { quantity } = await parseJson(request, z.object({ quantity: z.number().int().min(0).max(10) }));
  return json(await updateQuantity(await getCartOwner(), id, quantity));
});

/** DELETE /api/cart/items/:id */
export const DELETE = route<{ id: string }>(async (_request, { params }) => {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) throw new ValidationError("Invalid item.");
  const [owner, subject] = await Promise.all([getCartOwner(), getEventSubject()]);
  return json(await removeItem(owner, id, subject));
});
