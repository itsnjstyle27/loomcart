import type { Metadata, Route } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CheckCircle2, CircleDashed, MinusCircle } from "lucide-react";
import { requireAdminPage } from "@/server/auth/session";
import { getRecommendationAnalytics, rangeLabels, rangeSchema, CONTROL_ALGORITHM, type AnalyticsRange, type RecommendationFunnel } from "@/server/admin/analytics.service";
import type { RateComparison } from "@/server/admin/stats";
import { parseExperiment } from "@/server/personalization/engine/registry";
import { AdminHeading, AdminSkeleton, DataTable, Num, Panel, StatTile, percent } from "@/components/admin/admin-ui";
import { ColumnChart, LineChart, RatePanels } from "@/components/admin/charts";
import { formatDay, seriesColor } from "@/components/admin/chart-utils";
import { RangeTabs } from "@/components/admin/range-tabs";
import { SmartImage } from "@/components/ui/smart-image";
import { formatCompactMoney, formatMoney } from "@/shared/money";

export const metadata: Metadata = { title: "Recommendations" };

const surfaceLabels: Record<string, string> = { HOME: "Home page", PRODUCT: "Product page", CART: "Bag", ACCOUNT: "Account" };
const reasonLabels: Record<string, string> = {
  SIMILAR_TO_VIEWED_PRODUCT: "Similar to viewed",
  BASED_ON_WISHLIST: "Based on wishlist",
  COMPLETES_PURCHASE: "Completes a purchase",
  PREFERRED_CATEGORY: "Preferred category",
  PREFERRED_BRAND: "Preferred brand",
  PREFERRED_STYLE: "Preferred style",
  PRICE_MATCH: "Price match",
  TRENDING_IN_PREFERRED_CATEGORY: "Trending in a liked category",
  TRENDING: "Trending",
  NEW_ARRIVAL: "New arrival",
  DISCOVERY: "Discovery",
};

export default function AdminRecommendationsPage({ searchParams }: PageProps<"/admin/recommendations">) {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      {searchParams.then((params) => (
        <Recommendations range={rangeSchema.parse(params.range)} />
      ))}
    </Suspense>
  );
}

function Significance({ result }: { result: RateComparison }) {
  if (result.insufficientData) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted">
        <CircleDashed className="size-3.5" aria-hidden /> Not enough data
      </span>
    );
  }
  if (!result.significant) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted">
        <MinusCircle className="size-3.5" aria-hidden /> Not significant (p = {result.pValue?.toFixed(2)})
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs text-success">
      <CheckCircle2 className="size-3.5" aria-hidden /> Significant (p {result.pValue !== null && result.pValue < 0.001 ? "< 0.001" : `= ${result.pValue?.toFixed(3)}`})
    </span>
  );
}

function FunnelTable({ rows, label, labels, caption }: { rows: RecommendationFunnel[]; label: string; labels?: Record<string, string>; caption: string }) {
  if (rows.length === 0) return <p className="px-5 py-10 text-center text-sm text-muted">No impressions in this period.</p>;
  return (
    <DataTable caption={caption}>
      <thead>
        <tr>
          <th scope="col">{label}</th>
          <th scope="col" className="text-right!">
            Impressions
          </th>
          <th scope="col" className="text-right!">
            CTR
          </th>
          <th scope="col" className="text-right!">
            Add-to-bag
          </th>
          <th scope="col" className="text-right!">
            Conversion
          </th>
          <th scope="col" className="text-right!">
            Revenue
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <td>{labels?.[row.key] ?? row.key}</td>
            <td className="text-right">
              <Num>{row.impressions.toLocaleString("en-IN")}</Num>
            </td>
            <td className="text-right">
              <Num>{percent(row.ctr)}</Num>
            </td>
            <td className="text-right">
              <Num>{percent(row.cartRate, 2)}</Num>
            </td>
            <td className="text-right">
              <Num>{percent(row.conversionRate, 2)}</Num>
            </td>
            <td className="text-right">
              <Num>{formatMoney(row.revenueMinor)}</Num>
            </td>
          </tr>
        ))}
      </tbody>
    </DataTable>
  );
}

async function Recommendations({ range }: { range: AnalyticsRange }) {
  await requireAdminPage();
  const data = await getRecommendationAnalytics(range);
  const { totals, change } = data;
  const arms = parseExperiment(process.env.RECOMMENDER_EXPERIMENT);
  const armTotal = arms.reduce((sum, arm) => sum + arm.share, 0);

  return (
    <>
      <AdminHeading
        title="Recommendations"
        description={
          <>
            How &ldquo;You might like&rdquo; performs: every impression is logged with its algorithm version, surface, slot and reason, and clicks, add-to-bags and purchases are attributed back to it.
          </>
        }
      />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <RangeTabs range={range} basePath="/admin/recommendations" />
        <p className="text-xs text-muted">
          Live traffic split:{" "}
          {arms.map((arm, index) => (
            <span key={arm.version}>
              {index ? ", " : ""}
              <span className="font-mono text-ink-soft">{arm.version}</span> {Math.round((arm.share / armTotal) * 100)}%
            </span>
          ))}{" "}
          <span className="text-faint">(RECOMMENDER_EXPERIMENT)</span>
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
        <StatTile hero label="Attributed revenue" value={formatMoney(totals.revenueMinor)} change={change.revenueMinor} hint={`${formatCompactMoney(totals.revenuePerThousand)} per 1,000 impressions`} />
        <StatTile label="Impressions" value={totals.impressions.toLocaleString("en-IN")} change={change.impressions} hint={`${totals.requests.toLocaleString("en-IN")} rails · ${data.coverage.recommended}/${data.coverage.catalog} products shown`} />
        <StatTile label="Click-through rate" value={percent(totals.ctr)} change={change.ctr} />
        <StatTile label="Add-to-bag rate" value={percent(totals.cartRate, 2)} change={change.cartRate} />
        <StatTile label="Purchase rate" value={percent(totals.conversionRate, 2)} change={change.conversionRate} />
      </div>

      <Panel
        title="Algorithm comparison"
        description={`Each arm against the ${CONTROL_ALGORITHM} control. Pooled two-proportion z-test at α = 0.05; small arms are flagged rather than called.`}
        className="mt-4"
      >
        {data.byAlgorithm.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">No impressions in this period.</p>
        ) : (
          <>
            <RatePanels
              panels={[
                { key: "ctr", label: "Click-through rate", format: "percent", values: data.byAlgorithm.map((row) => ({ key: row.key, label: row.key, color: seriesColor(row.key), value: row.ctr, detail: `${row.clicks} clicks` })) },
                { key: "cart", label: "Add-to-bag rate", format: "percent", values: data.byAlgorithm.map((row) => ({ key: row.key, label: row.key, color: seriesColor(row.key), value: row.cartRate, detail: `${row.carts} adds` })) },
                { key: "conversion", label: "Purchase rate", format: "percent", values: data.byAlgorithm.map((row) => ({ key: row.key, label: row.key, color: seriesColor(row.key), value: row.conversionRate, detail: `${row.purchases} purchases` })) },
              ]}
            />
            {data.experiments.length ? (
              <ul className="mt-6 grid gap-3 border-t border-line pt-5 md:grid-cols-2">
                {data.experiments.map((experiment) => (
                  <li key={experiment.algorithm} className="space-y-2 text-sm">
                    <p>
                      <span className="font-mono">{experiment.algorithm}</span> <span className="text-muted">vs</span> <span className="font-mono">{experiment.control}</span>
                    </p>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="w-24 text-muted">CTR lift</span>
                      <Num className="font-medium">{experiment.ctr.lift === null ? "—" : `${experiment.ctr.lift >= 0 ? "+" : "−"}${Math.abs(experiment.ctr.lift * 100).toFixed(0)}%`}</Num>
                      <Significance result={experiment.ctr} />
                    </p>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="w-24 text-muted">Purchase lift</span>
                      <Num className="font-medium">{experiment.conversion.lift === null ? "—" : `${experiment.conversion.lift >= 0 ? "+" : "−"}${Math.abs(experiment.conversion.lift * 100).toFixed(0)}%`}</Num>
                      <Significance result={experiment.conversion} />
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        )}
      </Panel>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Panel title="Daily click-through rate" description="Per algorithm; days without impressions are gaps, not zeros." className="xl:col-span-2">
          <LineChart
            title={`Daily recommendation click-through rate by algorithm, ${rangeLabels[range].toLowerCase()}`}
            format="percent"
            series={data.ctrSeries.map((series) => ({
              key: series.key,
              label: series.key,
              color: seriesColor(series.key),
              points: series.points.map((point) => ({ x: point.day, label: formatDay(point.day), value: point.ctr, detail: point.impressions ? `${point.clicks}/${point.impressions}` : undefined })),
            }))}
          />
        </Panel>
        <Panel title="CTR by slot" description="Position bias: how much the first slots earn regardless of content.">
          <ColumnChart
            title="Click-through rate by rail position"
            valueLabel="CTR"
            format="percent"
            height={232}
            data={data.byPosition.map((row) => ({ key: String(row.position), label: `#${row.position}`, value: row.ctr, secondary: `${row.clicks} of ${row.impressions.toLocaleString("en-IN")} impressions` }))}
          />
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Panel title="By surface" bodyClassName="p-0">
          <FunnelTable rows={data.bySurface} label="Surface" labels={surfaceLabels} caption="Recommendation performance by surface" />
        </Panel>
        <Panel title="By reason shown" description="The explanation attached to each recommendation." bodyClassName="p-0">
          <FunnelTable rows={data.byReason} label="Reason" labels={reasonLabels} caption="Recommendation performance by reason" />
        </Panel>
      </div>

      <Panel title="Most-engaged recommended products" className="mt-4" bodyClassName="p-0">
        {data.topProducts.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted">No impressions in this period.</p>
        ) : (
          <DataTable caption="Most-engaged recommended products">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col" className="text-right!">
                  Impressions
                </th>
                <th scope="col" className="text-right!">
                  Clicks
                </th>
                <th scope="col" className="text-right!">
                  CTR
                </th>
                <th scope="col" className="text-right!">
                  Purchases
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
                      {product.name}
                    </Link>
                  </td>
                  <td className="text-right">
                    <Num>{product.impressions.toLocaleString("en-IN")}</Num>
                  </td>
                  <td className="text-right">
                    <Num>{product.clicks}</Num>
                  </td>
                  <td className="text-right">
                    <Num>{percent(product.ctr)}</Num>
                  </td>
                  <td className="text-right">
                    <Num>{product.purchases}</Num>
                  </td>
                  <td className="text-right">
                    <Num>{formatMoney(product.revenueMinor)}</Num>
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </Panel>

      <p className="mt-6 text-xs leading-relaxed text-muted">
        {data.profiles.count.toLocaleString("en-IN")} shoppers have a learned style profile (average {data.profiles.averageEvents} events). Revenue is attributed to the recommendation a line was added from, at
        the price paid. Clicks and add-to-bags only count for products that were actually served in that rail.
      </p>
    </>
  );
}
