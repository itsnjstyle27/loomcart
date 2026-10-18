"use client";

import type { Route } from "next";

import Link from "next/link";
import { Minus, Plus } from "lucide-react";
import { SmartImage } from "@/components/ui/smart-image";
import { removeCartLine, updateCartLine, useShop } from "@/components/shop/shop-store";
import { formatMoney } from "@/shared/money";
import type { CartLineDTO } from "@/shared/types/commerce";
import { cn } from "@/lib/utils";

const issueCopy: Record<NonNullable<CartLineDTO["issue"]>, string> = {
  UNAVAILABLE: "No longer available. Remove it to continue.",
  OUT_OF_STOCK: "Sold out in this size. Remove it to continue.",
  INSUFFICIENT_STOCK: "Fewer left than you selected. Lower the quantity.",
};

export function CartLine({ line, compact = false, onNavigate }: { line: CartLineDTO; compact?: boolean; onNavigate?: () => void }) {
  const pending = useShop((state) => state.pending.has(`line:${line.id}`));
  const canIncrease = line.quantity < line.maxQuantity;

  return (
    <div className={cn("flex gap-4 transition-opacity", pending && "opacity-50")} data-testid="cart-line">
      <Link href={`/products/${line.slug}` as Route} onClick={onNavigate} className={cn("relative shrink-0 overflow-hidden bg-sand", compact ? "h-28 w-22" : "h-36 w-28")}>
        {line.imageUrl ? <SmartImage src={line.imageUrl} alt={line.name} fill sizes="112px" className="object-cover" /> : null}
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow">{line.brand}</p>
            <Link href={`/products/${line.slug}` as Route} onClick={onNavigate} className="mt-1 block truncate text-sm hover:underline">
              {line.name}
            </Link>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
              <span className="inline-block size-2.5 rounded-full border border-line-strong" style={{ backgroundColor: line.colorHex }} aria-hidden />
              {line.colorName} · {line.size}
            </p>
          </div>
          <p className="shrink-0 text-sm tabular-nums">{formatMoney(line.lineTotalMinor)}</p>
        </div>
        {line.previousPriceMinor !== null ? (
          <p className="mt-1 text-xs text-warning">
            Price {line.unitPriceMinor < line.previousPriceMinor ? "dropped" : "changed"} from {formatMoney(line.previousPriceMinor)} to {formatMoney(line.unitPriceMinor)}
          </p>
        ) : null}
        {line.issue ? <p className="mt-1 text-xs text-danger">{issueCopy[line.issue]}</p> : line.stockLevel === "low" ? <p className="mt-1 text-xs text-warning">Low stock</p> : null}
        <div className="mt-auto flex items-center justify-between pt-3">
          {line.issue === "UNAVAILABLE" || line.issue === "OUT_OF_STOCK" ? (
            <span />
          ) : (
            <div className="flex items-center border border-line-strong" role="group" aria-label={`Quantity for ${line.name}`}>
              <button
                type="button"
                className="flex size-8 items-center justify-center disabled:opacity-30"
                onClick={() => updateCartLine(line.id, line.quantity - 1)}
                disabled={pending || line.quantity <= 1}
                aria-label="Decrease quantity"
              >
                <Minus className="size-3.5" strokeWidth={1.5} />
              </button>
              <span className="w-8 text-center text-sm tabular-nums" aria-live="polite">
                {line.quantity}
              </span>
              <button
                type="button"
                className="flex size-8 items-center justify-center disabled:opacity-30"
                onClick={() => updateCartLine(line.id, Math.min(line.quantity + 1, line.maxQuantity))}
                disabled={pending || !canIncrease}
                aria-label="Increase quantity"
              >
                <Plus className="size-3.5" strokeWidth={1.5} />
              </button>
            </div>
          )}
          <button type="button" onClick={() => removeCartLine(line.id)} disabled={pending} className="text-xs text-muted underline underline-offset-4 hover:text-ink">
            Remove
          </button>
        </div>
      </div>
    </div>
  );
}
