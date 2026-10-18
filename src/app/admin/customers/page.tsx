import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { requireAdminPage } from "@/server/auth/session";
import { listCustomers } from "@/server/admin/customer-admin.service";
import { AdminHeading, AdminSkeleton, DataTable, FilterTabs, Num, Pager, Panel, SearchBox } from "@/components/admin/admin-ui";
import { Badge } from "@/components/ui/misc";
import { formatMoney } from "@/shared/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Customers" };

const querySchema = z.object({
  status: z.enum(["ACTIVE", "SUSPENDED"]).optional().catch(undefined),
  q: z.string().trim().max(80).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
});

export default function AdminCustomersPage({ searchParams }: PageProps<"/admin/customers">) {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      {searchParams.then((params) => (
        <Customers {...querySchema.parse(params)} />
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
  return `/admin/customers${query ? `?${query}` : ""}`;
}

async function Customers({ status, q, page }: z.infer<typeof querySchema>) {
  await requireAdminPage();
  const result = await listCustomers({ status, q: q || undefined, page });
  return (
    <>
      <AdminHeading title="Customers" description={`${result.total.toLocaleString("en-IN")} ${status === "SUSPENDED" ? "suspended " : ""}customer account${result.total === 1 ? "" : "s"}. Lifetime value counts paid orders.`} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <FilterTabs
          label="Account status"
          active={status ?? "ALL"}
          items={[
            { key: "ALL", label: "All", href: href({ q }) },
            { key: "ACTIVE", label: "Active", href: href({ status: "ACTIVE", q }) },
            { key: "SUSPENDED", label: "Suspended", href: href({ status: "SUSPENDED", q }) },
          ]}
        />
        <SearchBox action="/admin/customers" defaultValue={q} placeholder="Search name or email" hidden={{ status }} />
      </div>
      <Panel bodyClassName="p-0">
        {result.customers.length === 0 ? (
          <p className="px-5 py-16 text-center text-sm text-muted">No customers match.</p>
        ) : (
          <DataTable caption="Customers">
            <thead>
              <tr>
                <th scope="col">Customer</th>
                <th scope="col">Joined</th>
                <th scope="col">Last order</th>
                <th scope="col" className="text-right!">
                  Orders
                </th>
                <th scope="col" className="text-right!">
                  Lifetime value
                </th>
              </tr>
            </thead>
            <tbody>
              {result.customers.map((customer) => (
                <tr key={customer.id}>
                  <td>
                    <Link href={`/admin/customers/${customer.id}` as Route} className="group block">
                      <span className="flex items-center gap-2">
                        <span className="group-hover:underline">{customer.name}</span>
                        {customer.status === "SUSPENDED" ? <Badge tone="danger">Suspended</Badge> : null}
                        {!customer.verified ? <Badge tone="outline">Unverified</Badge> : null}
                      </span>
                      <span className="block text-xs text-muted">{customer.email}</span>
                    </Link>
                  </td>
                  <td className="whitespace-nowrap text-muted">{formatDate(customer.createdAt)}</td>
                  <td className="whitespace-nowrap text-muted">{customer.lastOrderAt ? formatDate(customer.lastOrderAt) : "—"}</td>
                  <td className="text-right">
                    <Num>{customer.orders}</Num>
                  </td>
                  <td className="text-right">
                    <Num className="font-medium">{formatMoney(customer.lifetimeValueMinor)}</Num>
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
