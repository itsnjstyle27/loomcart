import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/ui/misc";
import { sizeCharts } from "@/shared/size-charts";
import { formatMoney } from "@/shared/money";
import { siteConfig } from "@/shared/site";

const topics = {
  "shipping-returns": { title: "Shipping & returns", description: "Delivery times, charges and how returns work." },
  "size-guide": { title: "Size guide", description: "Measurements for tops, bottoms and footwear." },
} as const;

type Topic = keyof typeof topics;

export function generateStaticParams() {
  return Object.keys(topics).map((topic) => ({ topic }));
}

export async function generateMetadata({ params }: PageProps<"/help/[topic]">): Promise<Metadata> {
  const { topic } = await params;
  const page = topics[topic as Topic];
  return page ? { title: page.title, description: page.description, alternates: { canonical: `/help/${topic}` } } : {};
}

export default async function HelpPage({ params }: PageProps<"/help/[topic]">) {
  const { topic } = await params;
  const page = topics[topic as Topic];
  if (!page) notFound();
  return (
    <div className="container-page max-w-3xl pt-10 lg:pt-14">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Help" }, { label: page.title }]} />
      <h1 className="display mt-6 text-5xl lg:text-6xl">{page.title}</h1>
      <div className="mt-10 space-y-8 text-sm leading-relaxed text-ink-soft">
        {topic === "shipping-returns" ? (
          <>
            <section>
              <h2 className="mb-2 text-base font-medium text-ink">Delivery</h2>
              <p>
                Standard delivery is {formatMoney(9_900)} and complimentary on orders over {formatMoney(siteConfig.freeShippingThreshold)}; it arrives in 3–6 working days. Express delivery is {formatMoney(24_900)} and arrives in 1–2 working days. Every order is tracked; you will find the tracking number in your account once it ships.
              </p>
            </section>
            <section>
              <h2 className="mb-2 text-base font-medium text-ink">Cancellations</h2>
              <p>You can cancel from your account until the order is dispatched. Paid orders are refunded to the original payment method automatically.</p>
            </section>
            <section>
              <h2 className="mb-2 text-base font-medium text-ink">Returns</h2>
              <p>Return unworn pieces with tags attached within {siteConfig.returnsDays} days of delivery. Refunds go back to your original payment method within 5–7 working days of the return arriving with us.</p>
            </section>
          </>
        ) : (
          Object.entries(sizeCharts).map(([kind, chart]) => (
            <section key={kind}>
              <h2 className="mb-3 text-base font-medium text-ink capitalize">{kind.toLowerCase()}</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-ink text-left">
                      {chart.columns.map((column) => (
                        <th key={column} scope="col" className="py-2 pr-4 font-medium">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {chart.rows.map((row) => (
                      <tr key={String(row[0])} className="border-b border-line">
                        {row.map((value, index) => (
                          <td key={index} className="py-2 pr-4 tabular-nums">
                            {value}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-muted">{chart.note}</p>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
