import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AlertTriangle, ArrowRight, Clock, PackageCheck, RotateCcw, Truck } from "lucide-react";
import { requireAdminPage } from "@/server/auth/session";
import { getDashboard, rangeLabels, rangeSchema, type AnalyticsRange } from "@/server/admin/analytics.service";
import { AdminHeading, AdminSkeleton, DataTable, Num, Panel, StatTile, StockBadge, percent } from "@/components/admin/admin-ui";
import { ColumnChart, Sparkline } from "@/components/admin/charts";
import { formatDay } from "@/components/admin/chart-utils";
import { RangeTabs } from "@/components/admin/range-tabs";
import { StatusPill } from "@/components/account/account-ui";
import { SmartImage } from "@/components/ui/smart-image";
import { formatCompactMoney, formatMoney } from "@/shared/money";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

export default function AdminDashboardPage({ searchParams }: PageProps<"/admin">) {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      {searchParams.then((params) => (
        <Dashboard range={rangeSchema.parse(params.range)} />
      ))}
    </Suspense>
  );
}

async function Dashboard({ range }: { range: AnalyticsRange }) {
  await requireAdminPage();
  const data = await getDashboard(range);
  const { kpis, attention, funnel } = data;
  const sparkValues = data.series.slice(-14).map((point) => point.revenueMinor);

  const attentionItems = [
    { label: "Orders to fulfil", value: attention.toFulfil, href: "/admin/orders?status=PAID", icon: PackageCheck, urgent: attention.toFulfil > 0 },
    { label: "In transit", value: attention.inTransit, href: "/admin/orders?status=SHIPPED", icon: Truck, urgent: false },
    { label: "Refunds in progress", value: attention.refundsPending, href: "/admin/orders?status=REFUND_PENDING", icon: RotateCcw, urgent: attention.refundsPending > 0 },
    { label: "Awaiting payment", value: attention.awaitingPayment, href: "/admin/orders?status=PENDING_PAYMENT", icon: Clock, urgent: false },
    { label: "Low-stock variants", value: attention.lowStock, href: "/admin/inventory?filter=low", icon: AlertTriangle, urgent: attention.lowStock > 0 },
  ];
  const funnelSteps = [
    { label: "Viewed a product", value: funnel.viewers, share: 1 },
    { label: "Added to bag", value: funnel.carters, share: funnel.viewers ? funnel.carters / funnel.viewers : 0 },
    { label: "Purchased", value: funnel.purchasers, share: funnel.viewers ? funnel.purchasers / funnel.viewers : 0 },
  ];

  return (
    <>
      <AdminHeading title="Dashboard" description={`Sales, demand and what needs attention. ${rangeLabels[range]}, compared with the ${range === "7d" ? "7" : range === "30d" ? "30" : "90"} days before.`} />
      <div className="mb-6">
        <RangeTabs range={range} basePath="/admin" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
        <StatTile
          hero
          label="Net revenue"
          value={formatMoney(kpis.netRevenue.value)}
          change={kpis.netRevenue.change}
          hint={data.refundsMinor ? `${formatCompactMoney(data.grossMinor)} gross · ${formatCompactMoney(data.refundsMinor)} refunded` : "Paid orders, net of refunds"}
          trend={<Sparkline values={sparkValues} />}
        />
        <StatTile label="Paid orders" value={kpis.orders.value.toLocaleString("en-IN")} change={kpis.orders.change} />
        <StatTile label="Average order value" value={formatMoney(kpis.aov.value)} change={kpis.aov.change} />
        <StatTile label="New customers" value={kpis.newCustomers.value.toLocaleString("en-IN")} change={kpis.newCustomers.change} />
        <StatTile label="Add-to-bag rate" value={percent(kpis.cartRate.value)} change={kpis.cartRate.change} hint="of product viewers" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Panel title="Revenue by day" description="Paid order value per store day (IST). Hover or use the arrow keys for each day." className="xl:col-span-2">
          <ColumnChart
            title={`Revenue by day, ${rangeLabels[range].toLowerCase()}`}
            valueLabel="Revenue"
            format="money"
            data={data.series.map((point) => ({ key: point.day, label: formatDay(point.day), value: point.revenueMinor, secondary: `${point.orders} order${point.orders === 1 ? "" : "s"}` }))}
            empty="No paid orders in this period."
          />
        </Panel>
        <Panel title="Needs attention" bodyClassName="p-0">
          <ul>
            {attentionItems.map(({ label, value, href, icon: Icon, urgent }) => (
              <li key={label} className="border-t border-line first:border-t-0">
                <Link href={href as Route} className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-paper/60">
                  <Icon className={urgent ? "size-4 text-accent" : "size-4 text-muted"} strokeWidth={1.5} aria-hidden />
                  <span className="flex-1 text-sm">{label}</span>
                  <Num className="text-sm font-medium">{value}</Num>
                  <ArrowRight className="size-3.5 text-faint transition-transform group-hover:translate-x-0.5" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          <div className="border-t border-line px-5 py-4">
            <p className="mb-3 text-xs text-muted">Shopper funnel · unique visitors</p>
            <ul className="space-y-2.5">
              {funnelSteps.map((step) => (
                <li key={step.label}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span>{step.label}</span>
                    <Num className="text-muted">
                      {step.value.toLocaleString("en-IN")}
                      {step.share < 1 ? ` · ${percent(step.share)}` : ""}
                    </Num>
                  </div>
                  <div className="h-2 bg-chart-grid">
                    <div className="h-full rounded-r-[4px] bg-chart-1" style={{ width: `${Math.max(step.value ? 1 : 0, step.share * 100)}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Panel title="Top products" description="By revenue in the period, with demand signals" className="xl:col-span-2" bodyClassName="p-0">
          {data.topProducts.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted">No sales in this period yet.</p>
          ) : (
            <DataTable caption="Top products by revenue">
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col" className="text-right!">
                    Views
                  </th>
                  <th scope="col" className="text-right!">
                    Add-to-bag
                  </th>
                  <th scope="col" className="text-right!">
                    Units
                  </th>
                  <th scope="col" className="text-right!">
                    Revenue
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.topProducts.map((product) => (
                  <tr key={product.productId}>
                    <td>
                      <Link href={`/admin/products/${product.productId}` as Route} className="flex items-center gap-3 hover:underline">
                        <span className="relative h-12 w-10 shrink-0 overflow-hidden bg-sand">{product.image ? <SmartImage src={product.image} alt="" fill sizes="40px" className="object-cover" /> : null}</span>
                        <span className="min-w-0">
                          <span className="block truncate">{product.name}</span>
                          <span className="block text-xs text-muted">{product.brand}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="text-right">
                      <Num>{product.views.toLocaleString("en-IN")}</Num>
                    </td>
                    <td className="text-right">
                      <Num>{product.views ? percent(product.cartRate) : "—"}</Num>
                    </td>
                    <td className="text-right">
                      <Num>{product.units}</Num>
                    </td>
                    <td className="text-right">
                      <Num className="font-medium">{formatMoney(product.revenueMinor)}</Num>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
        </Panel>
        <Panel title="Low stock" action={<Link href={"/admin/inventory?filter=low" as Route} className="text-xs text-muted hover:text-ink">Manage →</Link>} bodyClassName="p-0">
          {data.lowStock.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-muted">Every active variant is above its threshold.</p>
          ) : (
            <ul>
              {data.lowStock.map((variant) => (
                <li key={variant.id} className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 first:border-t-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm">{variant.productName}</p>
                    <p className="text-xs text-muted">
                      {variant.colorName} · {variant.size} · <span className="font-mono">{variant.sku}</span>
                    </p>
                  </div>
                  <StockBadge available={variant.available} threshold={variant.lowStockThreshold} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Recent orders" className="mt-4" action={<Link href="/admin/orders" className="text-xs text-muted hover:text-ink">All orders →</Link>} bodyClassName="p-0">
        <DataTable caption="Recent orders">
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Customer</th>
              <th scope="col">Placed</th>
              <th scope="col">Status</th>
              <th scope="col" className="text-right!">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {data.recentOrders.map((order) => (
              <tr key={order.id}>
                <td>
                  <Link href={`/admin/orders/${order.orderNumber}` as Route} className="font-mono text-xs hover:underline">
                    {order.orderNumber}
                  </Link>
                </td>
                <td>{order.customerName}</td>
                <td className="text-muted">{formatDateTime(order.createdAt)}</td>
                <td>
                  <StatusPill status={order.status} label={order.statusLabel} />
                </td>
                <td className="text-right">
                  <Num>{formatMoney(order.totalMinor)}</Num>
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      </Panel>
    </>
  );
}
