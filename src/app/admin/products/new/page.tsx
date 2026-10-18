import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { requireAdminPage } from "@/server/auth/session";
import { getProductFormOptions } from "@/server/admin/product-admin.service";
import { AdminHeading, AdminSkeleton } from "@/components/admin/admin-ui";
import { ProductEditor } from "@/components/admin/product-editor";

export const metadata: Metadata = { title: "New product" };

export default function NewProductPage() {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      <NewProduct />
    </Suspense>
  );
}

async function NewProduct() {
  await requireAdminPage();
  const options = await getProductFormOptions();
  return (
    <>
      <Link href="/admin/products" className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden /> Products
      </Link>
      <div className="mt-4">
        <AdminHeading title="New product" description="Starts as a draft. Publish once it has imagery and at least one in-stock variant." />
      </div>
      <ProductEditor productId={null} options={options} />
    </>
  );
}
