import { route, json } from "@/server/http/route";
import { requireUser } from "@/server/auth/session";
import { getOrderForUser } from "@/server/orders/order.service";
import { NotFoundError } from "@/server/errors";

/** GET /api/orders/:orderNumber — owner-scoped (another customer's order is a 404, not a 403). */
export const GET = route<{ orderNumber: string }>(async (_request, { params }) => {
  const user = await requireUser();
  const { orderNumber } = await params;
  if (!/^LC-\d{6}-[A-Z0-9]{5}$/.test(orderNumber)) throw new NotFoundError("Order");
  return json(await getOrderForUser(user.id, orderNumber));
});
