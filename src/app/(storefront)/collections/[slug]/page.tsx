import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getCollection, getCollections } from "@/server/catalog/catalog.queries";
import { ListingSkeleton, ListingView } from "@/components/listing/listing-view";
import { parseListingParams } from "@/shared/listing";
import { sizedImageUrl } from "@/shared/images";

export async function generateStaticParams() {
  const collections = await getCollections(false);
  return collections.length ? collections.map((collection) => ({ slug: collection.slug })) : [{ slug: "the-street-edit" }];
}

export async function generateMetadata({ params }: PageProps<"/collections/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const collection = await getCollection(slug);
  if (!collection) return { title: "Collection not found" };
  return {
    title: collection.title,
    description: collection.description ?? undefined,
    alternates: { canonical: `/collections/${slug}` },
    openGraph: { title: collection.title, description: collection.description ?? undefined, images: collection.imageUrl ? [sizedImageUrl(collection.imageUrl, 1200, 630)] : undefined },
  };
}

export default function CollectionPage({ params, searchParams }: PageProps<"/collections/[slug]">) {
  return (
    <Suspense fallback={<ListingSkeleton />}>
      {Promise.all([params, searchParams]).then(async ([{ slug }, raw]) => {
        const collection = await getCollection(slug);
        if (!collection) notFound();
        return <ListingView params={{ ...parseListingParams(raw), collection: slug }} basePath={`/collections/${slug}`} mode="collection" />;
      })}
    </Suspense>
  );
}
