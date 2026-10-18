import type { Metadata, Route } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { z } from "zod";
import { requireAdminPage } from "@/server/auth/session";
import { getProductForEdit, getProductFormOptions } from "@/server/admin/product-admin.service";
import { isAppError } from "@/server/errors";
import { AdminHeading, AdminSkeleton, ProductStatusBadge } from "@/components/admin/admin-ui";
import { ProductEditor } from "@/components/admin/product-editor";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Edit product" };

export default function EditProductPage({ params }: PageProps<"/admin/products/[id]">) {
  return <Suspense fallback={<AdminSkeleton />}>{params.then(({ id }) => <EditProduct id={id} />)}</Suspense>;
}

async function EditProduct({ id }: { id: string }) {
  await requireAdminPage();
  if (!z.uuid().safeParse(id).success) notFound();
  const [product, options] = await Promise.all([
    getProductForEdit(id).catch((error: unknown) => {
      if (isAppError(error) && error.status === 404) notFound();
      throw error;
    }),
    getProductFormOptions(),
  ]);
  return (
    <>
      <Link href="/admin/products" className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden /> Products
      </Link>
      <div className="mt-4">
        <AdminHeading
          title={product.input.name}
          description={
            <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
              <ProductStatusBadge status={product.status} />
              <span>
                {product.stats.salesCount} sold · {product.stats.ratingCount ? `${product.stats.rating?.toFixed(1)}★ from ${product.stats.ratingCount} reviews` : "no reviews"} · updated{" "}
                {formatDateTime(product.updatedAt)}
              </span>
            </span>
          }
          actions={
            <>
              <Link href={`/admin/inventory?q=${encodeURIComponent(product.input.slug)}` as Route} className="text-xs text-muted underline-offset-4 hover:text-ink hover:underline">
                Stock and ledger
              </Link>
              {product.status === "ACTIVE" ? (
                <Link href={`/products/${product.input.slug}` as Route} target="_blank" className="inline-flex items-center gap-1 text-xs text-muted underline-offset-4 hover:text-ink hover:underline">
                  View in store <ArrowUpRight className="size-3.5" aria-hidden />
                </Link>
              ) : null}
            </>
          }
        />
      </div>
      <ProductEditor key={product.updatedAt} productId={product.id} initial={product.input} options={options} stock={product.stock} />
    </>
  );
}
