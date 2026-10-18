"use client";

import { useActionState, useState } from "react";
import { refundOrderAction, transitionOrderAction } from "@/actions/admin";
import type { FormState } from "@/actions/form-state";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field, FormAlert, Input, NativeSelect, Textarea } from "@/components/ui/field";
import { formatMoney } from "@/shared/money";

const labels: Record<string, string> = { PROCESSING: "Preparing", SHIPPED: "Shipped", DELIVERED: "Delivered" };
const carriers = ["Delhivery", "Blue Dart", "DTDC", "Ekart", "India Post", "Shadowfax"];

/** Moves an order along the fulfilment path; SHIPPED requires a carrier and tracking number. */
export function FulfilmentForm({ orderId, nextStatuses }: { orderId: string; nextStatuses: string[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(transitionOrderAction, { status: "idle" });
  const [choice, setChoice] = useState(nextStatuses[0] ?? "");
  // After a successful move the allowed next steps change; fall back to the first valid one.
  const to = nextStatuses.includes(choice) ? choice : (nextStatuses[0] ?? "");
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  if (nextStatuses.length === 0) return <p className="text-sm text-muted">No fulfilment step is available in this status. Payment-driven changes happen automatically.</p>;
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="orderId" value={orderId} />
      {state.status === "success" ? <FormAlert tone="success">{state.message}</FormAlert> : null}
      {state.status === "error" && !Object.keys(errors).length ? <FormAlert>{state.message}</FormAlert> : null}
      <Field id="to" label="Move to" error={errors.to}>
        <NativeSelect id="to" name="to" value={to} onChange={(event) => setChoice(event.target.value)}>
          {nextStatuses.map((status) => (
            <option key={status} value={status}>
              {labels[status] ?? status}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {to === "SHIPPED" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="trackingCarrier" label="Carrier" error={errors.trackingCarrier}>
            <Input id="trackingCarrier" name="trackingCarrier" list="carriers" defaultValue={state.values?.trackingCarrier ?? "Delhivery"} required maxLength={80} />
            <datalist id="carriers">
              {carriers.map((carrier) => (
                <option key={carrier} value={carrier} />
              ))}
            </datalist>
          </Field>
          <Field id="trackingNumber" label="Tracking number" error={errors.trackingNumber}>
            <Input id="trackingNumber" name="trackingNumber" defaultValue={state.values?.trackingNumber} required maxLength={80} className="font-mono" />
          </Field>
        </div>
      ) : null}
      <Field id="note" label="Internal note" optional error={errors.note}>
        <Input id="note" name="note" defaultValue={state.values?.note} maxLength={300} />
      </Field>
      <Button type="submit" loading={pending} className="w-full">
        Mark as {(labels[to] ?? to).toLowerCase()}
      </Button>
      {to === "SHIPPED" ? <p className="text-xs text-muted">The customer is emailed the tracking details.</p> : null}
    </form>
  );
}

/** Full or partial refund through the gateway, confirmed in a dialog. */
export function RefundDialog({ orderId, refundableMinor, shipped }: { orderId: string; refundableMinor: number; shipped: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<FormState, FormData>(refundOrderAction, { status: "idle" });
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  if (refundableMinor <= 0) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-full">
          Refund…
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>
        <h2 className="display text-3xl">Refund order</h2>
        <p className="mt-2 text-sm text-muted">Up to {formatMoney(refundableMinor)} can be refunded to the original payment method.</p>
        {state.status === "success" ? (
          <div className="mt-6 space-y-4">
            <FormAlert tone="success">{state.message}</FormAlert>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
        ) : (
          <form action={action} className="mt-6 space-y-4">
            <input type="hidden" name="orderId" value={orderId} />
            {state.status === "error" && !Object.keys(errors).length ? <FormAlert>{state.message}</FormAlert> : null}
            <Field id="amountRupees" label="Amount (₹)" hint="Leave empty for a full refund." error={errors.amountRupees} optional>
              <Input id="amountRupees" name="amountRupees" inputMode="decimal" placeholder={(refundableMinor / 100).toFixed(2)} defaultValue={state.values?.amountRupees} />
            </Field>
            <Field id="reason" label="Reason" hint="Shown on the customer's order timeline." error={errors.reason}>
              <Textarea id="reason" name="reason" required minLength={5} maxLength={300} defaultValue={state.values?.reason} className="min-h-20" />
            </Field>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" name="restock" defaultChecked={!shipped} disabled={shipped} className="mt-0.5 size-4 accent-ink" />
              <span>
                Return items to stock
                <span className="block text-xs text-muted">{shipped ? "Shipped orders are restocked when the return arrives." : "The order has not shipped, so its units go back on sale."}</span>
              </span>
            </label>
            <Button type="submit" variant="danger" loading={pending} className="w-full">
              Issue refund
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
