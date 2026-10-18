import type { MetadataRoute } from "next";
import { getCollections, getNavigation, getStaticProductSlugs } from "@/server/catalog/catalog.queries";
import { siteConfig } from "@/shared/site";

/** Products, categories and collections from the cached catalogue (regenerated with it). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [products, navigation, collections] = await Promise.all([getStaticProductSlugs(5_000), getNavigation(), getCollections(false)]);
  const url = (path: string) => new URL(path, siteConfig.url).toString();
  return [
    { url: url("/"), changeFrequency: "daily", priority: 1 },
    { url: url("/products"), changeFrequency: "daily", priority: 0.8 },
    { url: url("/collections"), changeFrequency: "weekly", priority: 0.6 },
    ...navigation.flatMap((department) => [department, ...department.children]).map((category) => ({ url: url(`/products?category=${category.slug}`), changeFrequency: "daily" as const, priority: 0.7 })),
    ...collections.map((collection) => ({ url: url(`/collections/${collection.slug}`), changeFrequency: "weekly" as const, priority: 0.6 })),
    ...products.map((product) => ({ url: url(`/products/${product.slug}`), lastModified: product.updatedAt, changeFrequency: "weekly" as const, priority: 0.8 })),
  ];
}
