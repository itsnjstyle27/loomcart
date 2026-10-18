import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { Plus } from "lucide-react";
import { requireAdminPage } from "@/server/auth/session";
import { listProductsAdmin } from "@/server/admin/product-admin.service";
import { AdminHeading, AdminSkeleton, DataTable, FilterTabs, Num, Pager, Panel, ProductStatusBadge, SearchBox } from "@/components/admin/admin-ui";
import { Button } from "@/components/ui/button";
import { Price } from "@/components/ui/misc";
import { SmartImage } from "@/components/ui/smart-image";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Products" };

const querySchema = z.object({
  status: z.enum(["ACTIVE", "DRAFT", "ARCHIVED"]).optional().catch(undefined),
  q: z.string().trim().max(80).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export default function AdminProductsPage({ searchParams }: PageProps<"/admin/products">) {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      {searchParams.then((params) => (
        <Products {...querySchema.parse(params)} />
      ))}
    </Suspense>
  );
}

function href(input: { status?: string; q?: string; page?: number }) {
  const params = new URLSearchParams();
  if (input.status) params.set("status", input.status);
  if (input.q) params.set("q", input.q);
  if (input.page && input.page > 1) params.set("page", String(input.page));
  const query = params.toString();
  return `/admin/products${query ? `?${query}` : ""}`;
}

async function Products({ status, q, page }: z.infer<typeof querySchema>) {
  await requireAdminPage();
  const result = await listProductsAdmin({ status, q: q || undefined, page });
  const counts = result.statusCounts;
  return (
    <>
      <AdminHeading
        title="Products"
        description="Catalogue, pricing, imagery and the variant matrix. Stock changes go through Inventory so every unit is on the ledger."
        actions={
          <Button asChild size="sm">
            <Link href="/admin/products/new">
              <Plus /> New product
            </Link>
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <FilterTabs
          label="Product status"
          active={status ?? "ALL"}
          items={[
            { key: "ALL", label: "All", href: href({ q }), count: (counts.ACTIVE ?? 0) + (counts.DRAFT ?? 0) + (counts.ARCHIVED ?? 0) },
            { key: "ACTIVE", label: "Active", href: href({ status: "ACTIVE", q }), count: counts.ACTIVE ?? 0 },
            { key: "DRAFT", label: "Drafts", href: href({ status: "DRAFT", q }), count: counts.DRAFT ?? 0 },
            { key: "ARCHIVED", label: "Archived", href: href({ status: "ARCHIVED", q }), count: counts.ARCHIVED ?? 0 },
          ]}
        />
        <SearchBox action="/admin/products" defaultValue={q} placeholder="Search name, brand or SKU" hidden={{ status }} />
      </div>
      <Panel bodyClassName="p-0">
        {result.products.length === 0 ? (
          <p className="px-5 py-16 text-center text-sm text-muted">No products match.</p>
        ) : (
          <DataTable caption="Products">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Category</th>
                <th scope="col">Status</th>
                <th scope="col" className="text-right!">
                  Price
                </th>
                <th scope="col" className="text-right!">
                  Available
                </th>
                <th scope="col" className="text-right!">
                  Sold
                </th>
                <th scope="col">Updated</th>
              </tr>
            </thead>
            <tbody>
              {result.products.map((product) => (
                <tr key={product.id}>
                  <td>
                    <Link href={`/admin/products/${product.id}` as Route} className="group flex items-center gap-3">
                      <span className="relative h-14 w-11 shrink-0 overflow-hidden bg-sand">{product.image ? <SmartImage src={product.image} alt="" fill sizes="44px" className="object-cover" /> : null}</span>
                      <span className="min-w-0">
                        <span className="block truncate group-hover:underline">{product.name}</span>
                        <span className="block text-xs text-muted">
                          {product.brand} · {product.variantCount} variant{product.variantCount === 1 ? "" : "s"}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td className="text-muted">{product.category}</td>
                  <td>
                    <ProductStatusBadge status={product.status} />
                  </td>
                  <td className="text-right">
                    <Price priceMinor={product.priceMinor} compareAtMinor={product.compareAtPriceMinor} className="flex-col items-end gap-0" size="sm" />
                  </td>
                  <td className="text-right">
                    <Num className={product.available === 0 ? "text-danger" : undefined}>{product.available}</Num>
                    {product.lowVariants ? <span className="block text-xs text-warning">{product.lowVariants} low</span> : null}
                  </td>
                  <td className="text-right">
                    <Num>{product.salesCount}</Num>
                  </td>
                  <td className="whitespace-nowrap text-muted">{formatDate(product.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
        <Pager page={result.page} pageCount={result.pageCount} href={(target) => href({ status, q, page: target })} />
      </Panel>
    </>
  );
}
