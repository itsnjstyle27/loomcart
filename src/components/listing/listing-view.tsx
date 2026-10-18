import type { Route } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { getCollection, getFacets, getListing, getNavigation } from "@/server/catalog/catalog.queries";
import { ProductCard, ProductCardSkeleton } from "@/components/product/product-card";
import { Breadcrumbs, EmptyState } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { ListingResults, ListingTransition } from "@/components/listing/listing-transition";
import { FilterSidebar, MobileFilters } from "@/components/listing/filter-panel";
import { ActiveFilters, SortSelect } from "@/components/listing/listing-toolbar";
import { Pagination } from "@/components/listing/pagination";
import { TrackListing } from "@/components/listing/track-listing";
import { JsonLd, breadcrumbJsonLd } from "@/components/seo/json-ld";
import { hasActiveFilters, type ListingParams } from "@/shared/listing";
import { pluralize } from "@/lib/utils";

/**
 * Shared listing for /products, /search and /collections/[slug]. Results, facets and
 * taxonomy all come from the `use cache` layer keyed by the parsed URL params, so a shared
 * URL is a cache hit for every visitor.
 */
export async function ListingView({ params, basePath, mode }: { params: ListingParams; basePath: string; mode: "products" | "search" | "collection" }) {
  const [listing, facets, navigation, collection] = await Promise.all([
    getListing(params),
    getFacets({ q: params.q, category: params.category, collection: params.collection, for: params.for }),
    getNavigation(),
    params.collection ? getCollection(params.collection) : Promise.resolve(null),
  ]);

  const department = navigation.find((item) => item.slug === params.category);
  const leaf = navigation.flatMap((item) => item.children.map((child) => ({ ...child, parent: item }))).find((item) => item.slug === params.category);
  const title =
    mode === "search"
      ? params.q
        ? `“${params.q}”`
        : "Search"
      : mode === "collection"
        ? (collection?.title ?? "Collection")
        : params.sale
          ? "Sale"
          : (leaf?.name ?? department?.name ?? (params.sort === "newest" ? "New arrivals" : "All products"));
  const crumbs = [
    { label: "Home", href: "/" },
    ...(leaf ? [{ label: leaf.parent.name, href: `/products?category=${leaf.parent.slug}` }] : []),
    ...(mode === "collection" ? [{ label: "Collections", href: "/collections" }] : []),
    { label: mode === "search" ? "Search" : title },
  ];
  const showCategories = !leaf;

  return (
    <ListingTransition>
      <JsonLd data={breadcrumbJsonLd(crumbs.map((crumb) => ({ name: crumb.label, path: crumb.href ?? basePath })))} />
      <TrackListing category={params.category} brand={params.brand.length === 1 ? params.brand[0] : undefined} query={mode === "search" ? params.q : undefined} total={listing.total} />
      <div className="container-page pt-8 pb-10 lg:pt-12">
        <Breadcrumbs items={crumbs} />
        <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
          <div>
            {mode === "search" ? <p className="eyebrow mb-3">Search results</p> : collection?.eyebrow ? <p className="eyebrow mb-3">{collection.eyebrow}</p> : null}
            <h1 className="display text-5xl sm:text-6xl lg:text-7xl">{title}</h1>
            {collection?.description ? <p className="mt-4 max-w-xl text-sm leading-relaxed text-ink-soft">{collection.description}</p> : null}
            <p className="mt-3 text-sm text-muted" data-testid="result-count">
              {pluralize(listing.total, "piece")}
            </p>
          </div>
          {department ? (
            <nav aria-label={`${department.name} categories`} className="flex flex-wrap gap-2">
              {department.children.map((child) => (
                <Link key={child.slug} href={`/products?category=${child.slug}` as Route} className="border border-line-strong px-4 py-2 text-xs transition-colors hover:border-ink">
                  {child.name}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
      </div>

      <div className="container-page grid gap-10 lg:grid-cols-[15rem_1fr] xl:grid-cols-[16.5rem_1fr]">
        <FilterSidebar facets={facets} showCategories={showCategories} />
        <div>
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
            <div className="flex flex-1 flex-wrap items-center gap-3">
              <MobileFilters facets={facets} showCategories={showCategories} total={listing.total} />
              <ActiveFilters facets={facets} />
            </div>
            <SortSelect />
          </div>
          <ListingResults>
            {listing.items.length === 0 ? (
              <EmptyState
                icon={<Search />}
                title={mode === "search" && params.q ? "Nothing matched that search" : "No pieces match these filters"}
                description={hasActiveFilters(params) ? "Try removing a filter or two." : "Try a broader search such as “tee”, “linen” or “sneakers”."}
                action={
                  <Button asChild variant="secondary">
                    <Link href="/products">Browse everything</Link>
                  </Button>
                }
              />
            ) : (
              <ul className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:gap-x-6 lg:gap-y-14" data-testid="product-grid">
                {listing.items.map((product, index) => (
                  <li key={product.id}>
                    <ProductCard product={product} priority={index < 3} sizes="(min-width: 1280px) 26vw, (min-width: 768px) 30vw, 48vw" />
                  </li>
                ))}
              </ul>
            )}
            <Pagination basePath={basePath} params={params} page={listing.page} pageCount={listing.pageCount} />
          </ListingResults>
        </div>
      </div>
    </ListingTransition>
  );
}

export function ListingSkeleton() {
  return (
    <div className="container-page pt-8 lg:pt-12" aria-busy="true" aria-label="Loading products">
      <div className="skeleton h-3 w-40" />
      <div className="skeleton mt-6 h-14 w-80" />
      <div className="skeleton mt-4 h-3 w-24" />
      <div className="mt-10 grid gap-10 lg:grid-cols-[15rem_1fr]">
        <div className="hidden space-y-4 lg:block">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="skeleton h-10" />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:gap-x-6">
          {Array.from({ length: 6 }, (_, index) => (
            <ProductCardSkeleton key={index} />
          ))}
        </div>
      </div>
    </div>
  );
}
