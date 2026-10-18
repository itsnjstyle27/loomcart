"use client";

import { useState } from "react";
import { CreditCard, Smartphone, ShieldCheck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { formatMoney } from "@/shared/money";
import { cn } from "@/lib/utils";

/**
 * Test payment sheet for the mock gateway (development and E2E). It mirrors Razorpay's test
 * conventions: card 4111 1111 1111 1111 succeeds and 4000 0000 0000 0002 is declined; UPI
 * success@upi succeeds and failure@upi is declined. Card numbers and UPI ids never leave the
 * browser: only the method and simulated outcome are sent.
 */
export type MockOutcome = { method: "CARD" | "UPI"; outcome: "success" | "failure" };

export function MockPaymentSheet({ open, amountMinor, onClose, onSubmit }: { open: boolean; amountMinor: number; onClose: () => void; onSubmit: (outcome: MockOutcome) => Promise<void> }) {
  const [method, setMethod] = useState<"CARD" | "UPI">("CARD");
  const [card, setCard] = useState("4111 1111 1111 1111");
  const [upi, setUpi] = useState("success@upi");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const declined = method === "CARD" ? card.replace(/\s/g, "") === "4000000000000002" : upi.trim().toLowerCase().startsWith("failure");
    try {
      await onSubmit({ method, outcome: declined ? "failure" : "success" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="max-w-md" data-testid="mock-payment-sheet">
        <p className="eyebrow">Test mode · no money moves</p>
        <DialogTitle className="mt-2">Pay {formatMoney(amountMinor)}</DialogTitle>
        <DialogDescription>Simulated Razorpay checkout for local development.</DialogDescription>
        <div className="mt-6 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Payment method">
          {(
            [
              ["CARD", "Card", CreditCard],
              ["UPI", "UPI", Smartphone],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={method === value}
              onClick={() => setMethod(value)}
              className={cn("flex items-center justify-center gap-2 border py-3 text-sm transition-colors", method === value ? "border-ink bg-ink text-paper" : "border-line-strong hover:border-ink")}
            >
              <Icon className="size-4" strokeWidth={1.5} /> {label}
            </button>
          ))}
        </div>
        <div className="mt-6">
          {method === "CARD" ? (
            <div className="grid grid-cols-2 gap-3">
              <Field id="mock-card" label="Card number" className="col-span-2" hint="4111 1111 1111 1111 succeeds · 4000 0000 0000 0002 is declined">
                <Input id="mock-card" inputMode="numeric" autoComplete="off" value={card} onChange={(event) => setCard(event.target.value)} data-testid="mock-card-number" />
              </Field>
              <Field id="mock-expiry" label="Expiry">
                <Input id="mock-expiry" defaultValue="12 / 30" autoComplete="off" />
              </Field>
              <Field id="mock-cvv" label="CVV">
                <Input id="mock-cvv" defaultValue="123" autoComplete="off" type="password" />
              </Field>
            </div>
          ) : (
            <Field id="mock-upi" label="UPI ID" hint="success@upi succeeds · failure@upi is declined">
              <Input id="mock-upi" value={upi} onChange={(event) => setUpi(event.target.value)} autoComplete="off" data-testid="mock-upi-id" />
            </Field>
          )}
        </div>
        <Button size="lg" className="mt-6 w-full" onClick={submit} loading={busy} data-testid="mock-pay">
          Pay {formatMoney(amountMinor)}
        </Button>
        <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-muted">
          <ShieldCheck className="size-3.5" strokeWidth={1.5} /> Verified server-side by signature, exactly like Razorpay
        </p>
      </DialogContent>
    </Dialog>
  );
}
