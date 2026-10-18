import type { Db } from "@/server/db/client";
import { prisma } from "@/server/db/client";
import type { SearchSuggestion } from "@/shared/types/catalog";
import { unsplashUrl } from "@/shared/images";

/**
 * Search behind a provider interface. The UI and listing code only know `SearchProvider`;
 * moving to OpenSearch/Algolia means implementing these two methods and indexing products
 * from ProductService writes. Today: PostgreSQL full-text search over a generated, weighted
 * tsvector (name = A, brand/category/colours/tags = B) with a GIN index.
 */
export type RankedHit = { id: string; rank: number };

export interface SearchProvider {
  readonly name: string;
  search(query: string, options?: { limit?: number }): Promise<RankedHit[]>;
  suggest(query: string, options?: { limit?: number }): Promise<SearchSuggestion[]>;
}

/**
 * Turn free text into a safe prefix tsquery: only [a-z0-9] tokens survive, each becomes
 * `token:*` so "sneak" matches "sneaker" while typing. The string is still passed as a
 * bound parameter; the sanitising just keeps to_tsquery from throwing on syntax.
 */
export function toPrefixTsQuery(input: string, operator: "&" | "|" = "&"): string | null {
  const tokens = input
    .toLowerCase()
    .normalize("NFKD")
    .match(/[a-z0-9]+/g)
    ?.filter((token) => token.length >= 2)
    .slice(0, 6)
    .map((token) => `${token.slice(0, 30)}:*`);
  return tokens && tokens.length > 0 ? tokens.join(` ${operator} `) : null;
}

export class PostgresSearchProvider implements SearchProvider {
  readonly name = "postgres-fts";

  constructor(private readonly db: Db = prisma) {}

  private async run(tsquery: string, limit: number): Promise<RankedHit[]> {
    return this.db.$queryRaw<RankedHit[]>`
      SELECT p.id, ts_rank_cd(p."searchVector", q, 32)::float AS rank
      FROM "Product" p, to_tsquery('english', ${tsquery}) q
      WHERE p.status = 'ACTIVE' AND p."searchVector" @@ q
      ORDER BY rank DESC, p."popularityScore" DESC
      LIMIT ${limit}`;
  }

  async search(query: string, options: { limit?: number } = {}): Promise<RankedHit[]> {
    const limit = Math.min(options.limit ?? 500, 1_000);
    const strict = toPrefixTsQuery(query, "&");
    if (!strict) return [];
    const hits = await this.run(strict, limit);
    if (hits.length > 0) return hits;
    // Nothing matches every word ("black sneakers" when no sneaker is black): fall back to
    // any-word matching, still ranked by how many terms hit.
    const loose = toPrefixTsQuery(query, "|");
    return loose && loose !== strict ? this.run(loose, limit) : [];
  }

  async suggest(query: string, options: { limit?: number } = {}): Promise<SearchSuggestion[]> {
    const trimmed = query.trim();
    if (trimmed.length < 2) return [];
    const limit = options.limit ?? 6;
    const [hits, categories, brands] = await Promise.all([
      this.search(trimmed, { limit }),
      this.db.category.findMany({
        where: { name: { contains: trimmed, mode: "insensitive" } },
        select: { slug: true, name: true },
        take: 3,
      }),
      this.db.brand.findMany({
        where: { name: { contains: trimmed, mode: "insensitive" } },
        select: { slug: true, name: true },
        take: 3,
      }),
    ]);
    const products = hits.length
      ? await this.db.product.findMany({
          where: { id: { in: hits.map((hit) => hit.id) } },
          select: { id: true, slug: true, name: true, priceMinor: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } },
        })
      : [];
    const byId = new Map(products.map((product) => [product.id, product]));
    return [
      ...categories.map((category) => ({ kind: "category" as const, label: category.name, href: `/products?category=${category.slug}` })),
      ...brands.map((brand) => ({ kind: "brand" as const, label: brand.name, href: `/products?brand=${brand.slug}` })),
      ...hits.flatMap((hit) => {
        const product = byId.get(hit.id);
        if (!product) return [];
        const url = product.images[0]?.url;
        return [{ kind: "product" as const, label: product.name, href: `/products/${product.slug}`, imageUrl: url ? unsplashUrl(url) : null, priceMinor: product.priceMinor }];
      }),
    ];
  }
}

let provider: SearchProvider | undefined;
export function getSearchProvider(): SearchProvider {
  provider ??= new PostgresSearchProvider();
  return provider;
}
