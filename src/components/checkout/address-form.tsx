"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { addressSchema, indianStates } from "@/shared/schemas/address";
import { apiFetch, ApiError } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Field, FormAlert, Input, NativeSelect } from "@/components/ui/field";
import type { AddressDTO } from "@/shared/types/commerce";
import { useState } from "react";

type Input = z.input<typeof addressSchema>;
type Output = z.output<typeof addressSchema>;

/**
 * Address form (React Hook Form + the same zod schema the server enforces). Client
 * validation is for instant feedback only; the API re-validates, and server field errors
 * are mapped back onto the form.
 */
export function AddressForm({
  address,
  onSaved,
  onCancel,
  submitLabel = "Save address",
}: {
  address?: AddressDTO;
  onSaved: (address: AddressDTO) => void;
  onCancel?: () => void;
  submitLabel?: string;
}) {
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<Input, unknown, Output>({
    resolver: zodResolver(addressSchema),
    defaultValues: address
      ? {
          label: address.label ?? "",
          fullName: address.fullName,
          phone: address.phone,
          line1: address.line1,
          line2: address.line2 ?? "",
          landmark: address.landmark ?? "",
          city: address.city,
          state: address.state as Input["state"],
          postalCode: address.postalCode,
          isDefault: address.isDefault,
        }
      : { label: "", fullName: "", phone: "", line1: "", line2: "", landmark: "", city: "", postalCode: "", isDefault: false },
  });
  const { register, handleSubmit, formState, setError } = form;
  const errors = formState.errors;

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const saved = address
        ? await apiFetch<AddressDTO>(`/api/account/addresses/${address.id}`, { method: "PATCH", body: values })
        : await apiFetch<AddressDTO>("/api/account/addresses", { method: "POST", body: values });
      onSaved(saved);
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fieldErrors).length) {
        for (const [field, messages] of Object.entries(error.fieldErrors)) setError(field as keyof Input, { message: messages[0] });
      } else setFormError(error instanceof ApiError ? error.message : "We could not save this address.");
    }
  });

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
      {formError ? (
        <div className="sm:col-span-2">
          <FormAlert>{formError}</FormAlert>
        </div>
      ) : null}
      <Field id="fullName" label="Full name" error={errors.fullName?.message} className="sm:col-span-2">
        <Input id="fullName" autoComplete="name" {...register("fullName")} aria-invalid={Boolean(errors.fullName)} />
      </Field>
      <Field id="phone" label="Mobile number" error={errors.phone?.message} hint="For delivery updates only">
        <Input id="phone" type="tel" inputMode="tel" autoComplete="tel-national" {...register("phone")} aria-invalid={Boolean(errors.phone)} />
      </Field>
      <Field id="label" label="Label" optional error={errors.label?.message}>
        <Input id="label" placeholder="Home, Work…" {...register("label")} />
      </Field>
      <Field id="line1" label="Address" error={errors.line1?.message} className="sm:col-span-2">
        <Input id="line1" autoComplete="address-line1" placeholder="House number, street, area" {...register("line1")} aria-invalid={Boolean(errors.line1)} />
      </Field>
      <Field id="line2" label="Building / apartment" optional error={errors.line2?.message}>
        <Input id="line2" autoComplete="address-line2" {...register("line2")} />
      </Field>
      <Field id="landmark" label="Landmark" optional error={errors.landmark?.message}>
        <Input id="landmark" {...register("landmark")} />
      </Field>
      <Field id="city" label="City" error={errors.city?.message}>
        <Input id="city" autoComplete="address-level2" {...register("city")} aria-invalid={Boolean(errors.city)} />
      </Field>
      <Field id="postalCode" label="PIN code" error={errors.postalCode?.message}>
        <Input id="postalCode" inputMode="numeric" autoComplete="postal-code" maxLength={6} {...register("postalCode")} aria-invalid={Boolean(errors.postalCode)} />
      </Field>
      <Field id="state" label="State" error={errors.state?.message} className="sm:col-span-2">
        <NativeSelect id="state" autoComplete="address-level1" {...register("state")} aria-invalid={Boolean(errors.state)} defaultValue={address?.state ?? ""}>
          <option value="" disabled>
            Choose a state
          </option>
          {indianStates.map((state) => (
            <option key={state} value={state}>
              {state}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <label className="flex items-center gap-2.5 text-sm sm:col-span-2">
        <input type="checkbox" className="size-4 accent-ink" {...register("isDefault")} /> Use as my default address
      </label>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" loading={formState.isSubmitting}>
          {submitLabel}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
