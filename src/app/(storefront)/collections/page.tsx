import type { Route } from "next";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getCollections } from "@/server/catalog/catalog.queries";
import { SmartImage } from "@/components/ui/smart-image";
import { Breadcrumbs } from "@/components/ui/misc";

export const metadata: Metadata = { title: "Collections", alternates: { canonical: "/collections" } };

export default async function CollectionsPage() {
  const collections = await getCollections(false);
  return (
    <div className="container-page pt-8 lg:pt-12">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Collections" }]} />
      <h1 className="display mt-6 text-6xl lg:text-7xl">Collections</h1>
      <p className="mt-4 max-w-lg text-sm text-ink-soft">Edits built around a way of dressing rather than a season.</p>
      <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {collections.map((collection) => (
          <Link key={collection.slug} href={`/collections/${collection.slug}` as Route} className="group block">
            <div className="relative aspect-[4/5] overflow-hidden bg-sand">
              {collection.imageUrl ? <SmartImage src={collection.imageUrl} alt="" fill sizes="(min-width: 1024px) 32vw, 90vw" className="object-cover transition-transform duration-[1.2s] ease-out group-hover:scale-[1.03]" /> : null}
            </div>
            <p className="eyebrow mt-5">{collection.eyebrow}</p>
            <h2 className="display mt-1 text-4xl">{collection.title}</h2>
            <p className="mt-2 text-sm text-ink-soft">{collection.description}</p>
            <span className="mt-4 inline-flex items-center gap-2 text-xs font-medium tracking-[0.14em] uppercase">
              {collection.productCount} pieces <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" strokeWidth={1.5} />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
