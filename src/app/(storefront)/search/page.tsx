import type { Metadata } from "next";
import { Suspense } from "react";
import { ListingSkeleton, ListingView } from "@/components/listing/listing-view";
import { parseListingParams } from "@/shared/listing";

export const metadata: Metadata = { title: "Search", robots: { index: false, follow: true } };

/** /search?q= — full-text results (PostgreSQL FTS behind the SearchProvider interface). */
export default function SearchPage({ searchParams }: PageProps<"/search">) {
  return (
    <Suspense fallback={<ListingSkeleton />}>
      {searchParams.then((raw) => (
        <ListingView params={parseListingParams(raw)} basePath="/search" mode="search" />
      ))}
    </Suspense>
  );
}
