import type { Metadata } from "next";
import { Suspense } from "react";
import { ListingSkeleton, ListingView } from "@/components/listing/listing-view";
import { parseListingParams, listingQueryString } from "@/shared/listing";

export async function generateMetadata({ searchParams }: PageProps<"/products">): Promise<Metadata> {
  const params = parseListingParams(await searchParams);
  const label = params.category ? params.category.replaceAll("-", " ") : "All products";
  const title = `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
  return {
    title,
    description: `Shop ${label.toLowerCase()} at LoomCart: heavyweight essentials, tailoring and streetwear with free delivery over ₹2,999.`,
    // Canonical keeps only the category (filters and sorts are near-duplicates for search engines).
    alternates: { canonical: `/products${listingQueryString({ category: params.category })}` },
    robots: params.brand.length || params.color.length || params.size.length || params.page > 1 ? { index: false, follow: true } : undefined,
  };
}

/**
 * /products — URL-driven listing. The page itself is static; reading searchParams happens
 * inside the Suspense boundary so the shell (header, footer, skeleton) prerenders.
 */
export default function ProductsPage({ searchParams }: PageProps<"/products">) {
  return (
    <Suspense fallback={<ListingSkeleton />}>
      {searchParams.then((raw) => (
        <ListingView params={parseListingParams(raw)} basePath="/products" mode="products" />
      ))}
    </Suspense>
  );
}
