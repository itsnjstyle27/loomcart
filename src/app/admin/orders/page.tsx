import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { requireAdminPage } from "@/server/auth/session";
import { listOrdersAdmin } from "@/server/orders/order.service";
import { AdminHeading, AdminSkeleton, DataTable, FilterTabs, Num, Pager, Panel, SearchBox } from "@/components/admin/admin-ui";
import { StatusPill } from "@/components/account/account-ui";
import { formatMoney } from "@/shared/money";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Orders" };

const statuses = ["PAID", "PROCESSING", "SHIPPED", "DELIVERED", "PENDING_PAYMENT", "REFUND_PENDING", "REFUNDED", "CANCELLED", "EXPIRED"] as const;
const tabLabels: Record<(typeof statuses)[number], string> = {
  PAID: "To fulfil",
  PROCESSING: "Preparing",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  PENDING_PAYMENT: "Awaiting payment",
  REFUND_PENDING: "Refunding",
  REFUNDED: "Refunded",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};
const querySchema = z.object({
  status: z.enum(statuses).optional().catch(undefined),
  q: z.string().trim().max(80).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export default function AdminOrdersPage({ searchParams }: PageProps<"/admin/orders">) {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      {searchParams.then((params) => (
        <Orders {...querySchema.parse(params)} />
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
  return `/admin/orders${query ? `?${query}` : ""}`;
}

async function Orders({ status, q, page }: z.infer<typeof querySchema>) {
  await requireAdminPage();
  const result = await listOrdersAdmin({ status, q: q || undefined, page });
  const all = Object.values(result.statusCounts).reduce((sum, count) => sum + (count ?? 0), 0);
  return (
    <>
      <AdminHeading title="Orders" description="Search by order number, customer name or email. Fulfil, track and refund from each order." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <FilterTabs
          label="Order status"
          active={status ?? "ALL"}
          items={[{ key: "ALL", label: "All", href: href({ q }), count: all }, ...statuses.map((key) => ({ key, label: tabLabels[key], href: href({ status: key, q }), count: result.statusCounts[key] ?? 0 }))]}
        />
        <SearchBox action="/admin/orders" defaultValue={q} placeholder="Search orders" hidden={{ status }} />
      </div>
      <Panel bodyClassName="p-0">
        {result.orders.length === 0 ? (
          <p className="px-5 py-16 text-center text-sm text-muted">No orders match.</p>
        ) : (
          <DataTable caption="Orders">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Placed</th>
                <th scope="col">Customer</th>
                <th scope="col">Payment</th>
                <th scope="col">Status</th>
                <th scope="col" className="text-right!">Items</th>
                <th scope="col" className="text-right!">Total</th>
              </tr>
            </thead>
            <tbody>
              {result.orders.map((order) => (
                <tr key={order.id}>
                  <td>
                    <Link href={`/admin/orders/${order.orderNumber}` as Route} className="font-mono text-xs underline-offset-4 hover:underline">
                      {order.orderNumber}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap text-muted">{formatDateTime(order.placedAt)}</td>
                  <td>
                    <span className="block">{order.customerName}</span>
                    <span className="block text-xs text-muted">{order.customerEmail}</span>
                  </td>
                  <td className="text-xs text-muted">{order.paymentStatus ? `${order.paymentStatus.toLowerCase().replaceAll("_", " ")}${order.paymentMethod ? ` · ${order.paymentMethod}` : ""}` : "—"}</td>
                  <td>
                    <StatusPill status={order.status} label={order.statusLabel} />
                  </td>
                  <td className="text-right">
                    <Num>{order.itemCount}</Num>
                  </td>
                  <td className="text-right">
                    <Num className="font-medium">{formatMoney(order.totalMinor)}</Num>
                  </td>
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
