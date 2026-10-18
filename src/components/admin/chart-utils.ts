/** Server-safe chart helpers (importable from Server Components, unlike the chart module). */

const dayLabel = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** "2026-10-09" → "9 Oct" (keys are already store-local calendar days). */
export function formatDay(key: string) {
  return dayLabel.format(new Date(`${key}T00:00:00Z`));
}

/** Fixed colour per algorithm/entity in registry order, so a filter never repaints survivors. */
const seriesOrder = ["content-v1", "popularity-v1"];
const slots = ["var(--color-chart-1)", "var(--color-chart-2)", "var(--color-chart-3)"];

export function seriesColor(key: string): string {
  const index = seriesOrder.indexOf(key);
  return index >= 0 ? slots[index]! : "var(--color-chart-quiet)";
}
