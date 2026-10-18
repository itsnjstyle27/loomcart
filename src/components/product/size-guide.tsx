"use client";

import { useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { sizeCharts, type SizeChartKind } from "@/shared/size-charts";
import { cn } from "@/lib/utils";

export function SizeGuide({ kind, productName, children }: { kind: SizeChartKind; productName: string; children: ReactNode }) {
  const [unit, setUnit] = useState<"cm" | "in">("cm");
  if (kind === "ONE_SIZE") return null;
  const chart = sizeCharts[kind];
  const convert = (value: string | number, column: number) =>
    typeof value === "number" && column > 0 && chart.unit === "cm" && unit === "in" ? (value / 2.54).toFixed(1) : value;
  return (
    <Dialog>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogTitle>Size guide</DialogTitle>
        <DialogDescription>{productName}</DialogDescription>
        {chart.unit === "cm" ? (
          <div className="mt-6 inline-flex border border-line-strong p-0.5 text-xs" role="radiogroup" aria-label="Units">
            {(["cm", "in"] as const).map((value) => (
              <button key={value} type="button" role="radio" aria-checked={unit === value} onClick={() => setUnit(value)} className={cn("px-4 py-1.5", unit === value && "bg-ink text-paper")}>
                {value}
              </button>
            ))}
          </div>
        ) : null}
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-ink text-left">
                {chart.columns.map((column) => (
                  <th key={column} scope="col" className="py-2.5 pr-4 text-xs font-medium tracking-wide">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {chart.rows.map((row) => (
                <tr key={String(row[0])} className="border-b border-line">
                  {row.map((value, column) => (
                    <td key={column} className={cn("py-2.5 pr-4 tabular-nums", column === 0 && "font-medium")}>
                      {convert(value, column)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-5 text-xs leading-relaxed text-muted">{chart.note}</p>
      </DialogContent>
    </Dialog>
  );
}
