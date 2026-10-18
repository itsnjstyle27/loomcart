import { getProductCards } from "@/server/catalog/catalog.queries";
import { getVisitorContext } from "@/server/personalization/visitor-context";
import { ProductRail } from "@/components/product/product-rail";
import { ProductCard } from "@/components/product/product-card";
import { SectionHeading } from "@/components/ui/misc";

/**
 * "Recently viewed": the visitor's last ten distinct products, most recent first. Product
 * data comes from the shared catalogue cache; archived or deleted products simply drop out.
 * Renders nothing when there is no history.
 */
export async function RecentlyViewedSection({ excludeProductId, title = "Recently viewed" }: { excludeProductId?: string; title?: string }) {
  const { recentlyViewedIds } = await getVisitorContext();
  const ids = recentlyViewedIds.filter((id) => id !== excludeProductId);
  if (ids.length === 0) return null;
  const products = await getProductCards(ids);
  if (products.length === 0) return null;
  return (
    <section aria-labelledby="recently-viewed" className="container-page py-14 lg:py-20" data-testid="recently-viewed">
      <SectionHeading eyebrow="Pick up where you left off" title={<span id="recently-viewed">{title}</span>} />
      <ProductRail label={title}>
        {products.map((product) => (
          <ProductCard key={product.id} product={product} sizes="(min-width: 1024px) 18vw, 40vw" />
        ))}
      </ProductRail>
    </section>
  );
}
