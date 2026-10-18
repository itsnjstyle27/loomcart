"use client";

import { useActionState, useState } from "react";
import { adjustStockAction } from "@/actions/admin";
import type { FormState } from "@/actions/form-state";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field, FormAlert, Input, NativeSelect } from "@/components/ui/field";

/**
 * Restock or correct a variant's stock. Each opening of the dialog gets its own idempotency
 * key, so a double-submit or a retried request records the movement once.
 */
export function AdjustStockDialog({ variant }: { variant: { id: string; sku: string; label: string; stock: number; reserved: number } }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Adjust
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}>{open ? <AdjustForm variant={variant} onDone={() => setOpen(false)} /> : null}</DialogContent>
    </Dialog>
  );
}

function AdjustForm({ variant, onDone }: { variant: { id: string; sku: string; label: string; stock: number; reserved: number }; onDone: () => void }) {
  const [key] = useState(() => crypto.randomUUID());
  const [state, action, pending] = useActionState<FormState, FormData>(adjustStockAction, { status: "idle" });
  const [type, setType] = useState("RESTOCK");
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  return (
    <>
      <h2 className="display text-3xl">Adjust stock</h2>
      <p className="mt-2 text-sm text-muted">
        {variant.label} · <span className="font-mono">{variant.sku}</span>
      </p>
      <dl className="mt-4 grid grid-cols-3 border border-line text-center text-sm">
        <div className="p-3">
          <dt className="text-xs text-muted">On hand</dt>
          <dd className="mt-1 tabular-nums">{variant.stock}</dd>
        </div>
        <div className="border-x border-line p-3">
          <dt className="text-xs text-muted">Reserved</dt>
          <dd className="mt-1 tabular-nums">{variant.reserved}</dd>
        </div>
        <div className="p-3">
          <dt className="text-xs text-muted">Available</dt>
          <dd className="mt-1 tabular-nums">{variant.stock - variant.reserved}</dd>
        </div>
      </dl>
      {state.status === "success" ? (
        <div className="mt-6 space-y-4">
          <FormAlert tone="success">{state.message}</FormAlert>
          <Button variant="secondary" onClick={onDone}>
            Done
          </Button>
        </div>
      ) : (
        <form action={action} className="mt-6 space-y-4">
          <input type="hidden" name="variantId" value={variant.id} />
          <input type="hidden" name="idempotencyKey" value={key} />
          {state.status === "error" && !Object.keys(errors).length ? <FormAlert>{state.message}</FormAlert> : null}
          <Field id="type" label="Movement">
            <NativeSelect id="type" name="type" value={type} onChange={(event) => setType(event.target.value)}>
              <option value="RESTOCK">Restock (units received)</option>
              <option value="ADJUSTMENT">Correction (count, damage, loss)</option>
            </NativeSelect>
          </Field>
          <Field id="delta" label={type === "RESTOCK" ? "Units to add" : "Change (+/−)"} hint={type === "ADJUSTMENT" ? "Use a negative number to remove units. Reserved units cannot be removed." : undefined} error={errors.delta}>
            <Input id="delta" name="delta" inputMode="numeric" required defaultValue={state.values?.delta} placeholder={type === "RESTOCK" ? "24" : "-2"} />
          </Field>
          <Field id="reason" label="Reason" hint="Recorded on the inventory ledger with your name." error={errors.reason}>
            <Input id="reason" name="reason" required minLength={3} maxLength={200} defaultValue={state.values?.reason} placeholder={type === "RESTOCK" ? "PO-1042 received" : "Cycle count"} />
          </Field>
          <Button type="submit" loading={pending} className="w-full">
            Record movement
          </Button>
        </form>
      )}
    </>
  );
}
