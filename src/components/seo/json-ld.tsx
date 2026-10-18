import type { ProductDetail } from "@/shared/types/catalog";
import { siteConfig } from "@/shared/site";
import { sizedImageUrl } from "@/shared/images";

/**
 * JSON-LD structured data. `<` is escaped so a product name can never close the script tag
 * (the usual XSS vector with inline JSON).
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: siteConfig.name,
    url: siteConfig.url,
    logo: `${siteConfig.url}/icon.png`,
    contactPoint: [{ "@type": "ContactPoint", email: siteConfig.support, contactType: "customer service", areaServed: "IN" }],
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({ "@type": "ListItem", position: index + 1, name: item.name, item: new URL(item.path, siteConfig.url).toString() })),
  };
}

export function productJsonLd(product: ProductDetail) {
  const inStock = product.variants.some((variant) => variant.stockLevel !== "out");
  const prices = product.variants.map((variant) => variant.priceMinor);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description,
    sku: product.variants[0]?.sku,
    brand: { "@type": "Brand", name: product.brand.name },
    image: product.images.slice(0, 4).map((image) => sizedImageUrl(image.url, 1200)),
    material: product.material,
    color: product.colors.map((color) => color.name).join(", "),
    category: product.categoryPath.map((item) => item.name).join(" > "),
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: product.currency,
      lowPrice: (Math.min(...prices) / 100).toFixed(2),
      highPrice: (Math.max(...prices) / 100).toFixed(2),
      offerCount: product.variants.length,
      availability: inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      url: new URL(`/products/${product.slug}`, siteConfig.url).toString(),
    },
    ...(product.ratingAverage !== null
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: product.ratingAverage, reviewCount: product.ratingCount } }
      : {}),
  };
}
