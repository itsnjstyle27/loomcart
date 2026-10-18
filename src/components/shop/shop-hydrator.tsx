import { connection } from "next/server";
import { getCurrentUser } from "@/server/auth/session";
import { getCart } from "@/server/cart/cart.service";
import { getWishlistIds } from "@/server/wishlist/wishlist.service";
import { canAccessAdmin } from "@/server/auth/authorization";
import { readGuestCartToken } from "@/server/http/identity";
import { HydrateShop } from "@/components/shop/hydrate-shop";

/**
 * Dynamic island (rendered inside <Suspense> in the storefront layout): reads the session
 * and guest cookies at request time and seeds the client shop store. Everything around it,
 * including product grids, stays in the prerendered static shell.
 */
export async function ShopStateHydrator() {
  await connection();
  const user = await getCurrentUser();
  const [cart, wishlistIds] = await Promise.all([
    getCart(user ? { userId: user.id, guestToken: null } : { userId: null, guestToken: await readGuestCartToken() }),
    user ? getWishlistIds(user.id) : Promise.resolve([]),
  ]);
  return (
    <HydrateShop
      initial={{
        user: user ? { name: user.name, email: user.email, isAdmin: canAccessAdmin(user) } : null,
        cart,
        wishlistIds,
      }}
    />
  );
}
