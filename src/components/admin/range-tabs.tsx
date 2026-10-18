import { FilterTabs } from "@/components/admin/admin-ui";

export type RangeKey = "7d" | "30d" | "90d";
export const rangeTabLabels: Record<RangeKey, string> = { "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days" };

/** Date-range presets: first in the filter row, scoping every figure on the page. */
export function RangeTabs({ range, basePath }: { range: RangeKey; basePath: string }) {
  return (
    <FilterTabs
      label="Date range"
      active={range}
      items={(["7d", "30d", "90d"] as const).map((key) => ({ key, label: rangeTabLabels[key], href: key === "30d" ? basePath : `${basePath}?range=${key}` }))}
    />
  );
}
