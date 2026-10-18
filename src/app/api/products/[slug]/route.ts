import { route, json } from "@/server/http/route";
import { getProductDetail } from "@/server/catalog/catalog.queries";
import { NotFoundError } from "@/server/errors";

/** GET /api/products/:slug — product detail DTO (variants expose stock level, never exact counts). */
export const GET = route<{ slug: string }>(async (_request, { params }) => {
  const { slug } = await params;
  if (!/^[a-z0-9-]{1,180}$/.test(slug)) throw new NotFoundError("Product");
  const product = await getProductDetail(slug);
  if (!product) throw new NotFoundError("Product");
  return json(product, { headers: { "cache-control": "public, max-age=60, stale-while-revalidate=300" } });
});
