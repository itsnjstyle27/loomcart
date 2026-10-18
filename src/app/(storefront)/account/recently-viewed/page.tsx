import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Eye } from "lucide-react";
import { requireUserPage } from "@/server/auth/session";
import { getAccountHistory } from "@/server/recently-viewed/recently-viewed.service";
import { getProductCards } from "@/server/catalog/catalog.queries";
import { AccountHeading, AccountSkeleton } from "@/components/account/account-ui";
import { ProductCard } from "@/components/product/product-card";
import { EmptyState } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Recently viewed", robots: { index: false } };

async function RecentlyViewed() {
  const user = await requireUserPage("/account/recently-viewed");
  const history = await getAccountHistory(user.id);
  const cards = await getProductCards(history.map((entry) => entry.productId));
  const viewedAt = new Map(history.map((entry) => [entry.productId, entry.viewedAt]));
  return (
    <>
      <AccountHeading title="Recently viewed" description="Your last ten pieces, newest first. Viewing one again moves it to the front." />
      {cards.length === 0 ? (
        <EmptyState
          icon={<Eye />}
          title="Nothing here yet"
          action={
            <Button asChild>
              <Link href="/products">Browse the store</Link>
            </Button>
          }
        />
      ) : (
        <ul className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 xl:grid-cols-4" data-testid="recently-viewed-list">
          {cards.map((product) => (
            <li key={product.id}>
              <ProductCard product={product} sizes="(min-width: 1280px) 18vw, 45vw" />
              <p className="mt-1 text-[0.6875rem] text-muted">Viewed {formatDateTime(new Date(viewedAt.get(product.id) ?? 0))}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function RecentlyViewedPage() {
  return (
    <Suspense fallback={<AccountSkeleton />}>
      <RecentlyViewed />
    </Suspense>
  );
}
