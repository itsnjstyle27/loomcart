import { Suspense } from "react";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { CartDrawer } from "@/components/cart/cart-drawer";
import { ShopStateHydrator } from "@/components/shop/shop-hydrator";

/**
 * Storefront shell. Header and footer are static (cached taxonomy); the only request-time
 * work in the layout is the shop-state island, which streams in after the shell.
 */
export default function StorefrontLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="min-h-[60vh]">
        {children}
      </main>
      <SiteFooter />
      <CartDrawer />
      <Suspense fallback={null}>
        <ShopStateHydrator />
      </Suspense>
    </>
  );
}
