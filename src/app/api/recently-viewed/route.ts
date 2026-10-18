import { route, json } from "@/server/http/route";
import { getCurrentUser } from "@/server/auth/session";
import { readGuestHistory } from "@/server/http/identity";
import { getAccountHistory } from "@/server/recently-viewed/recently-viewed.service";
import { getProductCards } from "@/server/catalog/catalog.queries";

/** GET /api/recently-viewed — last ten distinct products, most recent first (account or guest cookie). */
export const GET = route(async () => {
  const user = await getCurrentUser();
  const history = user ? await getAccountHistory(user.id) : await readGuestHistory();
  const cards = await getProductCards(history.map((entry) => entry.productId));
  const viewedAt = new Map(history.map((entry) => [entry.productId, new Date(entry.viewedAt).toISOString()]));
  return json({ items: cards.map((product) => ({ product, viewedAt: viewedAt.get(product.id) })) });
});
