"use client";

import { useActionState } from "react";
import { setCustomerStatusAction } from "@/actions/admin";
import type { FormState } from "@/actions/form-state";
import { Button } from "@/components/ui/button";
import { Field, FormAlert, Input } from "@/components/ui/field";

/** Suspend (signs the customer out everywhere and blocks sign-in) or reinstate an account. */
export function CustomerStatusForm({ customerId, status }: { customerId: string; status: "ACTIVE" | "SUSPENDED" }) {
  const [state, action, pending] = useActionState<FormState, FormData>(setCustomerStatusAction, { status: "idle" });
  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const suspending = status === "ACTIVE";
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="customerId" value={customerId} />
      <input type="hidden" name="status" value={suspending ? "SUSPENDED" : "ACTIVE"} />
      {state.status === "success" ? <FormAlert tone="success">{state.message}</FormAlert> : null}
      {state.status === "error" && !Object.keys(errors).length ? <FormAlert>{state.message}</FormAlert> : null}
      <p className="text-sm text-muted">
        {suspending ? "Suspending revokes every session immediately and blocks sign-in. Orders and data are kept." : "This account is suspended. Reinstating lets the customer sign in again."}
      </p>
      <Field id="reason" label="Reason" optional={!suspending} error={errors.reason} hint="Recorded in the audit log.">
        <Input id="reason" name="reason" defaultValue={state.values?.reason} maxLength={300} required={suspending} />
      </Field>
      <Button type="submit" variant={suspending ? "danger" : "secondary"} loading={pending} className="w-full">
        {suspending ? "Suspend account" : "Reinstate account"}
      </Button>
    </form>
  );
}
