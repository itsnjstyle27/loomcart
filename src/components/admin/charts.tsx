"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { formatCompactMoney, formatMoney } from "@/shared/money";
import { cn } from "@/lib/utils";

/**
 * Hand-rolled SVG charts for the back office (no chart library: three small forms do not
 * justify ~100 KB of client JS). They follow one spec:
 *  - thin marks: columns ≤ 24px with a 4px rounded data end, 2px lines, ≥ 8px end dots with
 *    a 2px surface ring; hairline solid gridlines; one y-axis, always from zero
 *  - text uses text tokens, never the series colour; series identity comes from a key mark
 *  - a hover/focus layer by default (crosshair for lines, per-column for columns), keyboard
 *    reachable with the arrow keys, and a table view so no value is hover-only
 *  - categorical colours are fixed per entity (see seriesColor), never by rank
 */

export type ValueFormat = "money" | "count" | "percent";

function formatValue(value: number, format: ValueFormat, compact = false): string {
  if (format === "money") return compact ? formatCompactMoney(value) : formatMoney(value);
  if (format === "percent") return `${(value * 100).toFixed(compact ? 0 : 1)}%`;
  return new Intl.NumberFormat("en-IN", compact ? { notation: "compact", maximumFractionDigits: 1 } : {}).format(value);
}

function niceScale(max: number, count = 4): { top: number; ticks: number[] } {
  if (!(max > 0)) return { top: 1, ticks: [0] };
  const raw = max / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalised = raw / magnitude;
  const step = (normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 2.5 ? 2.5 : normalised <= 5 ? 5 : 10) * magnitude;
  const top = Math.ceil(max / step) * step;
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step) };
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Path for a column with a 4px rounded data end and a square baseline. */
function columnPath(x: number, y: number, width: number, height: number) {
  const radius = Math.min(4, width / 2, height);
  if (height <= 0) return "";
  return `M${x},${y + height} V${y + radius} Q${x},${y} ${x + radius},${y} H${x + width - radius} Q${x + width},${y} ${x + width},${y + radius} V${y + height} Z`;
}

function Tooltip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const tooltipWidth = 176;
  const left = Math.max(0, Math.min(width - tooltipWidth, x - tooltipWidth / 2));
  return (
    <div className="pointer-events-none absolute top-0 z-10 border border-line bg-canvas px-3 py-2 text-xs shadow-lg shadow-ink/5" style={{ left, width: tooltipWidth }} role="presentation">
      {children}
    </div>
  );
}

function TableView({ caption, headers, rows }: { caption: string; headers: string[]; rows: (string | number)[][] }) {
  return (
    <details className="group mt-3 text-xs">
      <summary className="cursor-pointer text-muted select-none hover:text-ink">View as table</summary>
      <div className="mt-2 max-h-64 overflow-auto border border-line">
        <table className="w-full text-left tabular-nums">
          <caption className="sr-only">{caption}</caption>
          <thead className="sticky top-0 bg-paper">
            <tr>
              {headers.map((header, index) => (
                <th key={header} scope="col" className={cn("px-3 py-1.5 font-medium text-muted", index > 0 && "text-right")}>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-t border-line">
                {row.map((cell, index) => (
                  <td key={index} className={cn("px-3 py-1.5", index > 0 && "text-right")}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const margin = { top: 20, right: 12, bottom: 28, left: 56 };

// ─── Column chart (one series) ─────────────────────────────────────────────────────────────

export type ColumnDatum = { key: string; label: string; value: number; secondary?: string };

export function ColumnChart({
  data,
  format,
  title,
  valueLabel,
  height = 240,
  empty = "No data in this period.",
}: {
  data: ColumnDatum[];
  format: ValueFormat;
  title: string;
  valueLabel: string;
  height?: number;
  empty?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const descriptionId = useId();
  const max = Math.max(0, ...data.map((datum) => datum.value));
  const { top, ticks } = niceScale(max);
  const plotWidth = Math.max(0, width - margin.left - margin.right);
  const plotHeight = height - margin.top - margin.bottom;
  const band = data.length ? plotWidth / data.length : 0;
  const barWidth = Math.max(2, Math.min(24, band - 2, band * 0.72));
  const y = (value: number) => margin.top + plotHeight - (value / top) * plotHeight;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(plotWidth / 64))));
  const maxIndex = max > 0 ? data.findIndex((datum) => datum.value === max) : -1;
  const total = data.reduce((sum, datum) => sum + datum.value, 0);

  const pick = (event: PointerEvent<SVGRectElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const index = Math.floor((event.clientX - bounds.left) / Math.max(1, band));
    setActive(Math.max(0, Math.min(data.length - 1, index)));
  };
  const onKey = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    setActive((current) => Math.max(0, Math.min(data.length - 1, (current ?? (event.key === "ArrowRight" ? -1 : data.length)) + (event.key === "ArrowRight" ? 1 : -1))));
  };
  const activeDatum = active === null ? undefined : data[active];

  return (
    <div>
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 ? (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={title}
            aria-describedby={descriptionId}
            tabIndex={0}
            onKeyDown={onKey}
            onBlur={() => setActive(null)}
            className="block overflow-visible focus-visible:outline-offset-4"
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={margin.left} x2={width - margin.right} y1={y(tick)} y2={y(tick)} stroke="var(--color-chart-grid)" strokeWidth={1} shapeRendering="crispEdges" />
                <text x={margin.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted text-[0.6875rem] tabular-nums">
                  {formatValue(tick, format, true)}
                </text>
              </g>
            ))}
            {data.map((datum, index) => {
              const x = margin.left + index * band + (band - barWidth) / 2;
              const barTop = y(datum.value);
              return (
                <g key={datum.key}>
                  <path d={columnPath(x, barTop, barWidth, margin.top + plotHeight - barTop)} fill="var(--color-chart-1)" opacity={active === null || active === index ? 1 : 0.45} className="transition-opacity duration-150" />
                  {index % labelEvery === 0 ? (
                    <text x={x + barWidth / 2} y={height - 8} textAnchor="middle" className="fill-muted text-[0.6875rem]">
                      {datum.label}
                    </text>
                  ) : null}
                </g>
              );
            })}
            {maxIndex >= 0 && active === null ? (
              <text x={margin.left + maxIndex * band + band / 2} y={y(max) - 6} textAnchor="middle" className="fill-ink-soft text-[0.6875rem] font-medium tabular-nums">
                {formatValue(max, format, true)}
              </text>
            ) : null}
            <line x1={margin.left} x2={width - margin.right} y1={margin.top + plotHeight} y2={margin.top + plotHeight} stroke="var(--color-line-strong)" strokeWidth={1} shapeRendering="crispEdges" />
            <rect x={margin.left} y={margin.top} width={plotWidth} height={plotHeight} fill="transparent" onPointerMove={pick} onPointerLeave={() => setActive(null)} />
          </svg>
        ) : null}
        {max === 0 && width > 0 ? <p className="absolute inset-0 flex items-center justify-center text-sm text-muted">{empty}</p> : null}
        {activeDatum && active !== null ? (
          <Tooltip x={margin.left + active * band + band / 2} width={width}>
            <p className="text-sm font-semibold tabular-nums">{formatValue(activeDatum.value, format)}</p>
            <p className="text-muted">
              {valueLabel} · {activeDatum.label}
            </p>
            {activeDatum.secondary ? <p className="mt-0.5 text-muted">{activeDatum.secondary}</p> : null}
          </Tooltip>
        ) : null}
      </div>
      <p id={descriptionId} className="sr-only">
        {`${title}. ${data.length} values, total ${formatValue(total, format)}, highest ${formatValue(max, format)}${maxIndex >= 0 ? ` on ${data[maxIndex]?.label}` : ""}. Use the arrow keys to read each value, or open the table view.`}
      </p>
      <TableView caption={title} headers={["", valueLabel]} rows={data.map((datum) => [datum.label, formatValue(datum.value, format)])} />
    </div>
  );
}

// ─── Multi-line chart ──────────────────────────────────────────────────────────────────────

export type LineSeries = { key: string; label: string; color: string; points: { x: string; label: string; value: number | null; detail?: string }[] };

export function LineChart({ series, format, title, height = 260 }: { series: LineSeries[]; format: ValueFormat; title: string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const descriptionId = useId();
  const length = series[0]?.points.length ?? 0;
  const values = series.flatMap((item) => item.points.flatMap((point) => (point.value === null ? [] : [point.value])));
  const max = Math.max(0, ...values);
  const { top, ticks } = niceScale(max);
  const right = 96; // room for end labels
  const plotWidth = Math.max(0, width - margin.left - right);
  const plotHeight = height - margin.top - margin.bottom;
  const x = (index: number) => margin.left + (length <= 1 ? plotWidth / 2 : (index / (length - 1)) * plotWidth);
  const y = (value: number) => margin.top + plotHeight - (value / top) * plotHeight;
  const labelEvery = Math.max(1, Math.ceil(length / Math.max(1, Math.floor(plotWidth / 64))));

  const segments = (points: LineSeries["points"]) => {
    const parts: string[] = [];
    let open = false;
    points.forEach((point, index) => {
      if (point.value === null) {
        open = false;
        return;
      }
      parts.push(`${open ? "L" : "M"}${x(index).toFixed(1)},${y(point.value).toFixed(1)}`);
      open = true;
    });
    return parts.join(" ");
  };
  const lastPoints = series.map((item) => {
    for (let index = item.points.length - 1; index >= 0; index -= 1) {
      const value = item.points[index]?.value;
      if (value !== null && value !== undefined) return { index, value };
    }
    return null;
  });
  // End labels only when they would not collide; otherwise the legend and tooltip carry identity.
  const endYs = lastPoints.flatMap((point) => (point ? [y(point.value)] : []));
  const endLabelsFit = endYs.every((value, index) => endYs.every((other, otherIndex) => otherIndex === index || Math.abs(value - other) >= 16));

  const pick = (event: PointerEvent<SVGRectElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - bounds.left) / Math.max(1, bounds.width);
    setActive(Math.max(0, Math.min(length - 1, Math.round(ratio * (length - 1)))));
  };
  const onKey = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    setActive((current) => Math.max(0, Math.min(length - 1, (current ?? (event.key === "ArrowRight" ? -1 : length)) + (event.key === "ArrowRight" ? 1 : -1))));
  };

  return (
    <div>
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-soft" aria-label="Legend">
        {series.map((item) => (
          <li key={item.key} className="inline-flex items-center gap-2">
            <svg width="16" height="8" aria-hidden>
              <line x1="0" x2="16" y1="4" y2="4" stroke={item.color} strokeWidth="2" strokeLinecap="round" />
            </svg>
            {item.label}
          </li>
        ))}
      </ul>
      <div ref={ref} className="relative" style={{ height }}>
        {width > 0 ? (
          <svg width={width} height={height} role="img" aria-label={title} aria-describedby={descriptionId} tabIndex={0} onKeyDown={onKey} onBlur={() => setActive(null)} className="block overflow-visible focus-visible:outline-offset-4">
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={margin.left} x2={margin.left + plotWidth} y1={y(tick)} y2={y(tick)} stroke="var(--color-chart-grid)" strokeWidth={1} shapeRendering="crispEdges" />
                <text x={margin.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted text-[0.6875rem] tabular-nums">
                  {formatValue(tick, format, true)}
                </text>
              </g>
            ))}
            {series[0]?.points.map((point, index) =>
              index % labelEvery === 0 ? (
                <text key={point.x} x={x(index)} y={height - 8} textAnchor="middle" className="fill-muted text-[0.6875rem]">
                  {point.label}
                </text>
              ) : null,
            )}
            {active !== null ? <line x1={x(active)} x2={x(active)} y1={margin.top} y2={margin.top + plotHeight} stroke="var(--color-line-strong)" strokeWidth={1} shapeRendering="crispEdges" /> : null}
            {series.map((item, seriesIndex) => {
              const last = lastPoints[seriesIndex];
              return (
                <g key={item.key}>
                  <path d={segments(item.points)} fill="none" stroke={item.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  {last ? <circle cx={x(last.index)} cy={y(last.value)} r={4} fill={item.color} stroke="var(--color-canvas)" strokeWidth={2} /> : null}
                  {last && endLabelsFit ? (
                    <text x={x(last.index) + 10} y={y(last.value)} dy="0.32em" className="fill-ink-soft text-[0.6875rem] tabular-nums">
                      {item.label} {formatValue(last.value, format, true)}
                    </text>
                  ) : null}
                  {active !== null && item.points[active]?.value !== null && item.points[active] ? (
                    <circle cx={x(active)} cy={y(item.points[active].value!)} r={4} fill={item.color} stroke="var(--color-canvas)" strokeWidth={2} />
                  ) : null}
                </g>
              );
            })}
            <line x1={margin.left} x2={margin.left + plotWidth} y1={margin.top + plotHeight} y2={margin.top + plotHeight} stroke="var(--color-line-strong)" strokeWidth={1} shapeRendering="crispEdges" />
            <rect x={margin.left} y={margin.top} width={plotWidth} height={plotHeight} fill="transparent" onPointerMove={pick} onPointerLeave={() => setActive(null)} />
          </svg>
        ) : null}
        {values.length === 0 && width > 0 ? <p className="absolute inset-0 flex items-center justify-center text-sm text-muted">No data in this period.</p> : null}
        {active !== null && series[0]?.points[active] ? (
          <Tooltip x={x(active)} width={width}>
            <p className="mb-1 text-muted">{series[0].points[active].label}</p>
            <ul className="space-y-1">
              {series.map((item) => {
                const point = item.points[active];
                return (
                  <li key={item.key} className="flex items-center gap-2">
                    <svg width="12" height="6" aria-hidden>
                      <line x1="0" x2="12" y1="3" y2="3" stroke={item.color} strokeWidth="2" strokeLinecap="round" />
                    </svg>
                    <span className="font-semibold tabular-nums">{point?.value === null || point === undefined ? "—" : formatValue(point.value, format)}</span>
                    <span className="truncate text-muted">{item.label}</span>
                  </li>
                );
              })}
            </ul>
            {series.some((item) => item.points[active]?.detail) ? <p className="mt-1 text-muted">{series.map((item) => item.points[active]?.detail).filter(Boolean).join(" · ")}</p> : null}
          </Tooltip>
        ) : null}
      </div>
      <p id={descriptionId} className="sr-only">{`${title}. ${series.length} series over ${length} days. Use the arrow keys to step through days, or open the table view.`}</p>
      <TableView
        caption={title}
        headers={["", ...series.map((item) => item.label)]}
        rows={(series[0]?.points ?? []).map((point, index) => [point.label, ...series.map((item) => (item.points[index]?.value === null || !item.points[index] ? "—" : formatValue(item.points[index].value!, format)))])}
      />
    </div>
  );
}

// ─── Small multiples of horizontal bars (compare a few entities on several rates) ────────

export type RatePanel = { key: string; label: string; format: ValueFormat; values: { key: string; label: string; color: string; value: number; detail?: string }[] };

export function RatePanels({ panels }: { panels: RatePanel[] }) {
  const entities = panels[0]?.values ?? [];
  return (
    <div>
      {entities.length > 1 ? (
        <ul className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-soft" aria-label="Legend">
          {entities.map((entity) => (
            <li key={entity.key} className="inline-flex items-center gap-2">
              <span className="size-2.5" style={{ background: entity.color }} aria-hidden />
              {entity.label}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="grid gap-6 sm:grid-cols-3">
        {panels.map((panel) => {
          const max = Math.max(...panel.values.map((value) => value.value), 0) || 1;
          return (
            <figure key={panel.key}>
              <figcaption className="mb-2 text-xs text-muted">{panel.label}</figcaption>
              <ul className="space-y-2">
                {panel.values.map((value) => (
                  <li key={value.key} className="group" title={`${value.label}: ${formatValue(value.value, panel.format)}${value.detail ? ` (${value.detail})` : ""}`}>
                    <span className="sr-only">{value.label}: </span>
                    <div className="flex items-center gap-2">
                      <div className="h-4 min-w-0 flex-1">
                        <div className="h-full rounded-r-[4px] transition-opacity group-hover:opacity-80" style={{ width: `${Math.max(1, (value.value / max) * 100)}%`, background: value.color }} />
                      </div>
                      <span className="w-14 shrink-0 text-right text-xs font-medium tabular-nums">{formatValue(value.value, panel.format)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </figure>
          );
        })}
      </div>
    </div>
  );
}

// ─── Sparkline (stat tiles) ────────────────────────────────────────────────────────────────

/** 12-ish point trend in the de-emphasis hue with the current period in the accent. */
export function Sparkline({ values, width = 112, height = 36 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 0) || 1;
  const step = (width - 8) / (values.length - 1);
  const points = values.map((value, index) => [4 + index * step, height - 4 - (value / max) * (height - 8)] as const);
  const last = points[points.length - 1]!;
  return (
    <svg width={width} height={height} aria-hidden className="overflow-visible">
      <polyline points={points.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(" ")} fill="none" stroke="var(--color-chart-quiet)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r={4} fill="var(--color-chart-1)" stroke="var(--color-canvas)" strokeWidth={2} />
    </svg>
  );
}
