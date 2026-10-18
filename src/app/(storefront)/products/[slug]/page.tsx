import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RotateCcw, Truck } from "lucide-react";
import { getProductDetail, getRelatedProducts, getStaticProductSlugs } from "@/server/catalog/catalog.queries";
import { ProductGallery } from "@/components/product/product-gallery";
import { PurchasePanel } from "@/components/product/purchase-panel";
import { ProductSelectionProvider } from "@/components/product/product-selection";
import { ProductViewTracker } from "@/components/product/product-view-tracker";
import { ReviewsSection } from "@/components/product/reviews-section";
import { RecommendationSection, RailSkeleton } from "@/components/recommendations/recommendation-section";
import { RecentlyViewedSection } from "@/components/recommendations/recently-viewed-section";
import { ProductRail } from "@/components/product/product-rail";
import { ProductCard } from "@/components/product/product-card";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Breadcrumbs, SectionHeading } from "@/components/ui/misc";
import { JsonLd, breadcrumbJsonLd, productJsonLd } from "@/components/seo/json-ld";
import { sizedImageUrl } from "@/shared/images";
import { formatMoney } from "@/shared/money";
import { siteConfig } from "@/shared/site";

/** Prerender the catalogue at build; anything newer is served an app shell and filled in (ISR). */
export async function generateStaticParams() {
  const slugs = await getStaticProductSlugs(200);
  return slugs.length > 0 ? slugs.map(({ slug }) => ({ slug })) : [{ slug: "boxy-heavyweight-tee" }];
}

export async function generateMetadata({ params }: PageProps<"/products/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProductDetail(slug);
  if (!product) return { title: "Product not found", robots: { index: false } };
  const description = `${product.description.slice(0, 150)}… ${formatMoney(product.priceMinor)} at ${siteConfig.name}.`;
  const image = product.images[0] ? sizedImageUrl(product.images[0].url, 1200, 1500) : undefined;
  return {
    title: `${product.name} by ${product.brand.name}`,
    description,
    alternates: { canonical: `/products/${product.slug}` },
    openGraph: { type: "website", title: product.name, description, images: image ? [{ url: image, width: 1200, height: 1500, alt: product.name }] : undefined },
    twitter: { card: "summary_large_image", title: product.name, description, images: image ? [image] : undefined },
  };
}

/**
 * The page returns its shell immediately and resolves `params` inside Suspense, so client
 * navigations from a product card paint a skeleton instantly while the (cached, usually
 * prerendered) product streams in.
 */
export default function ProductPage({ params }: PageProps<"/products/[slug]">) {
  return (
    <Suspense fallback={<ProductSkeleton />}>
      {params.then(({ slug }) => (
        <ProductContent slug={slug} />
      ))}
    </Suspense>
  );
}

function ProductSkeleton() {
  return (
    <div className="container-page pt-6 lg:pt-10" aria-busy="true" aria-label="Loading product">
      <div className="skeleton h-3 w-56" />
      <div className="mt-6 grid gap-10 lg:grid-cols-12 lg:gap-14">
        <div className="skeleton aspect-[4/5] lg:col-span-7" />
        <div className="space-y-4 lg:col-span-5">
          <div className="skeleton h-3 w-24" />
          <div className="skeleton h-12 w-4/5" />
          <div className="skeleton h-5 w-28" />
          <div className="skeleton mt-8 h-9 w-40" />
          <div className="skeleton h-12 w-full" />
          <div className="skeleton h-13 w-full" />
        </div>
      </div>
    </div>
  );
}

async function ProductContent({ slug }: { slug: string }) {
  const product = await getProductDetail(slug);
  if (!product) notFound();

  const firstAvailable = product.variants.find((variant) => variant.stockLevel !== "out") ?? product.variants[0];
  const crumbs = [{ label: "Home", href: "/" }, ...product.categoryPath.map((item) => ({ label: item.name, href: `/products?category=${item.slug}` })), { label: product.name }];

  return (
    <>
      <JsonLd data={productJsonLd(product)} />
      <JsonLd data={breadcrumbJsonLd(crumbs.map((crumb) => ({ name: crumb.label, path: crumb.href ?? `/products/${product.slug}` })))} />
      <ProductViewTracker productId={product.id} />

      <div className="container-page pt-6 lg:pt-10">
        <Breadcrumbs items={crumbs} />
        <ProductSelectionProvider initialColor={firstAvailable?.colorName ?? product.colors[0]?.name ?? ""}>
          <div className="mt-6 grid gap-10 lg:grid-cols-12 lg:gap-14">
            <div className="lg:col-span-7">
              <ProductGallery images={product.images} productName={product.name} />
            </div>
            <div className="lg:col-span-5">
              <div className="lg:sticky lg:top-28">
                <PurchasePanel product={product} />
                <ul className="mt-8 space-y-3 border-y border-line py-6 text-sm">
                  <li className="flex gap-3">
                    <Truck className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
                    <span>
                      Free delivery over {formatMoney(siteConfig.freeShippingThreshold)}. Ships in 1–2 days; arrives in 3–6 working days.
                    </span>
                  </li>
                  <li className="flex gap-3">
                    <RotateCcw className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
                    <span>{siteConfig.returnsDays}-day free returns on unworn pieces.</span>
                  </li>
                </ul>
                <Accordion type="multiple" defaultValue={["details"]}>
                  <AccordionItem value="details">
                    <AccordionTrigger>Details</AccordionTrigger>
                    <AccordionContent>
                      <p>{product.description}</p>
                      {product.fit ? <p className="mt-3 capitalize">Fit: {product.fit}</p> : null}
                      <p className="mt-1 text-xs text-muted">Style {product.variants[0]?.sku.split("-").slice(0, 2).join("-")}</p>
                    </AccordionContent>
                  </AccordionItem>
                  <AccordionItem value="material">
                    <AccordionTrigger>Material & care</AccordionTrigger>
                    <AccordionContent>
                      <p>{product.material}</p>
                      <p className="mt-3">{product.careInstructions}</p>
                    </AccordionContent>
                  </AccordionItem>
                  <AccordionItem value="shipping">
                    <AccordionTrigger>Shipping & returns</AccordionTrigger>
                    <AccordionContent>
                      <p>Standard delivery is {formatMoney(9_900)} and free over {formatMoney(siteConfig.freeShippingThreshold)}; express delivery (1–2 days) is {formatMoney(24_900)}.</p>
                      <p className="mt-3">Return unworn items within {siteConfig.returnsDays} days from your account for a full refund to the original payment method.</p>
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
              </div>
            </div>
          </div>
        </ProductSelectionProvider>
      </div>

      <ReviewsSection productId={product.id} slug={product.slug} />

      <Related productId={product.id} />

      <Suspense fallback={<RailSkeleton title="You might also like" />}>
        <RecommendationSection surface="PRODUCT" anchorProductIds={[product.id]} title="You might also like" eyebrow="More to discover" />
      </Suspense>
      <Suspense fallback={null}>
        <RecentlyViewedSection excludeProductId={product.id} />
      </Suspense>
    </>
  );
}

async function Related({ productId }: { productId: string }) {
  const products = await getRelatedProducts(productId, 8);
  if (products.length === 0) return null;
  return (
    <section className="container-page border-t border-line py-16 lg:py-20" aria-labelledby="related-heading">
      <SectionHeading eyebrow="Same category" title={<span id="related-heading">More like this</span>} />
      <ProductRail label="More like this">
        {products.map((related) => (
          <ProductCard key={related.id} product={related} />
        ))}
      </ProductRail>
    </section>
  );
}
