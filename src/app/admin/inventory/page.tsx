import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { X } from "lucide-react";
import { requireAdminPage } from "@/server/auth/session";
import { getVariantLedger, listInventory, type InventoryFilter } from "@/server/admin/inventory-admin.service";
import { AdminHeading, AdminSkeleton, DataTable, FilterTabs, Num, Pager, Panel, SearchBox, StatTile, StockBadge } from "@/components/admin/admin-ui";
import { AdjustStockDialog } from "@/components/admin/adjust-stock-dialog";
import { SmartImage } from "@/components/ui/smart-image";
import { formatDateTime } from "@/lib/utils";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Inventory" };

const querySchema = z.object({
  filter: z.enum(["all", "low", "out"]).catch("all"),
  q: z.string().trim().max(80).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  variant: z.uuid().optional().catch(undefined),
});

type Query = z.infer<typeof querySchema>;

export default function AdminInventoryPage({ searchParams }: PageProps<"/admin/inventory">) {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      {searchParams.then((params) => (
        <Inventory {...querySchema.parse(params)} />
      ))}
    </Suspense>
  );
}

function href(input: { filter?: InventoryFilter; q?: string; page?: number; variant?: string }) {
  const params = new URLSearchParams();
  if (input.filter && input.filter !== "all") params.set("filter", input.filter);
  if (input.q) params.set("q", input.q);
  if (input.page && input.page > 1) params.set("page", String(input.page));
  if (input.variant) params.set("variant", input.variant);
  const query = params.toString();
  return `/admin/inventory${query ? `?${query}` : ""}`;
}

const movementLabels: Record<string, string> = { RESTOCK: "Restock", SALE: "Sale", RETURN: "Return", RESERVATION: "Reserved", RELEASE: "Released", ADJUSTMENT: "Correction" };

async function Inventory({ filter, q, page, variant }: Query) {
  await requireAdminPage();
  const [result, ledger] = await Promise.all([listInventory({ q, filter, page }), variant ? getVariantLedger(variant).catch(() => null) : Promise.resolve(null)]);
  const { summary } = result;
  return (
    <>
      <AdminHeading title="Inventory" description="Every unit movement is written to an append-only ledger with the order, operator and reason. Reserved units are held by orders awaiting payment." />
      <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Units on hand" value={summary.units.toLocaleString("en-IN")} hint={`${summary.variants} active variants`} />
        <StatTile label="Reserved for unpaid orders" value={summary.reserved.toLocaleString("en-IN")} hint="Released if payment lapses" />
        <StatTile label="Low stock" value={summary.low.toLocaleString("en-IN")} hint="At or under their threshold" />
        <StatTile label="Sold out" value={summary.out.toLocaleString("en-IN")} hint="Hidden from size selectors" />
      </div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <FilterTabs
          label="Stock filter"
          active={filter}
          items={[
            { key: "all", label: "All variants", href: href({ q }) },
            { key: "low", label: "Low stock", href: href({ filter: "low", q }), count: summary.low },
            { key: "out", label: "Sold out", href: href({ filter: "out", q }), count: summary.out },
          ]}
        />
        <SearchBox action="/admin/inventory" defaultValue={q} placeholder="Search product, colour or SKU" hidden={{ filter: filter === "all" ? undefined : filter }} />
      </div>

      <div className={cn("grid gap-4", ledger && "2xl:grid-cols-[1fr_26rem]")}>
        <Panel bodyClassName="p-0">
          {result.rows.length === 0 ? (
            <p className="px-5 py-16 text-center text-sm text-muted">No variants match.</p>
          ) : (
            <DataTable caption="Variant stock">
              <thead>
                <tr>
                  <th scope="col">Variant</th>
                  <th scope="col">SKU</th>
                  <th scope="col" className="text-right!">
                    On hand
                  </th>
                  <th scope="col" className="text-right!">
                    Reserved
                  </th>
                  <th scope="col">Availability</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.id} className={cn(row.id === variant && "bg-paper", !row.isActive && "text-muted")}>
                    <td>
                      <div className="flex items-center gap-3">
                        <span className="relative h-12 w-10 shrink-0 overflow-hidden bg-sand">{row.image ? <SmartImage src={row.image} alt="" fill sizes="40px" className="object-cover" /> : null}</span>
                        <span className="min-w-0">
                          <Link href={`/admin/products/${row.productId}` as Route} className="block truncate hover:underline">
                            {row.productName}
                          </Link>
                          <span className="flex items-center gap-1.5 text-xs text-muted">
                            <span className="size-2.5 rounded-full border border-black/10" style={{ background: row.colorHex }} aria-hidden />
                            {row.colorName} · {row.size}
                            {!row.isActive ? " · retired" : ""}
                            {row.productStatus === "DRAFT" ? " · draft" : ""}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="font-mono text-xs">{row.sku}</td>
                    <td className="text-right">
                      <Num>{row.stockQuantity}</Num>
                    </td>
                    <td className="text-right">
                      <Num className={row.reservedQuantity ? undefined : "text-faint"}>{row.reservedQuantity}</Num>
                    </td>
                    <td>
                      <StockBadge available={row.available} threshold={row.lowStockThreshold} />
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-2">
                        <Link href={href({ filter, q, page, variant: row.id }) as Route} scroll={false} className="text-xs text-muted underline-offset-4 hover:text-ink hover:underline">
                          Ledger
                        </Link>
                        <AdjustStockDialog variant={{ id: row.id, sku: row.sku, label: `${row.productName} · ${row.colorName} · ${row.size}`, stock: row.stockQuantity, reserved: row.reservedQuantity }} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
          <Pager page={result.page} pageCount={result.pageCount} href={(target) => href({ filter, q, page: target })} />
        </Panel>

        {ledger ? (
          <Panel
            title="Ledger"
            description={`${ledger.variant.product.name} · ${ledger.variant.colorName} · ${ledger.variant.size}`}
            action={
              <Link href={href({ filter, q, page }) as Route} scroll={false} aria-label="Close ledger" className="p-1 text-muted hover:text-ink">
                <X className="size-4" />
              </Link>
            }
            className="self-start 2xl:sticky 2xl:top-6"
            bodyClassName="p-0"
          >
            <p className="border-b border-line px-5 py-3 text-xs text-muted">
              Now <span className="text-ink tabular-nums">{ledger.variant.stockQuantity}</span> on hand, <span className="text-ink tabular-nums">{ledger.variant.reservedQuantity}</span> reserved,{" "}
              <span className="text-ink tabular-nums">{ledger.variant.available}</span> available.
            </p>
            <ol className="max-h-[36rem] overflow-y-auto">
              {ledger.entries.map((entry) => (
                <li key={entry.id} className="border-t border-line px-5 py-3 text-sm first:border-t-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium">{movementLabels[entry.type] ?? entry.type}</span>
                    <span className="text-xs text-muted tabular-nums">
                      {entry.stockDelta ? `stock ${entry.stockDelta > 0 ? "+" : ""}${entry.stockDelta}` : ""}
                      {entry.stockDelta && entry.reservedDelta ? " · " : ""}
                      {entry.reservedDelta ? `reserved ${entry.reservedDelta > 0 ? "+" : ""}${entry.reservedDelta}` : ""}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    → {entry.stockAfter} on hand / {entry.reservedAfter} reserved · {formatDateTime(entry.createdAt)}
                  </p>
                  {entry.orderNumber || entry.reason || entry.actor ? (
                    <p className="mt-0.5 text-xs text-ink-soft">
                      {entry.orderNumber ? (
                        <Link href={`/admin/orders/${entry.orderNumber}` as Route} className="font-mono underline-offset-4 hover:underline">
                          {entry.orderNumber}
                        </Link>
                      ) : null}
                      {entry.orderNumber && (entry.reason || entry.actor) ? " · " : ""}
                      {entry.reason}
                      {entry.actor ? ` · by ${entry.actor}` : ""}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          </Panel>
        ) : null}
      </div>
    </>
  );
}
