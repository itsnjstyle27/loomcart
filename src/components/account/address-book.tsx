"use client";

import { useState } from "react";
import { MapPin, Plus } from "lucide-react";
import { toast } from "sonner";
import { AddressForm } from "@/components/checkout/address-form";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { apiFetch, ApiError } from "@/lib/api-client";
import type { AddressDTO } from "@/shared/types/commerce";

export function AddressBook({ initial }: { initial: AddressDTO[] }) {
  const [addresses, setAddresses] = useState(initial);
  const [editing, setEditing] = useState<AddressDTO | "new" | null>(initial.length === 0 ? "new" : null);
  const [deleting, setDeleting] = useState<AddressDTO | null>(null);

  const reload = async () => setAddresses(await apiFetch<AddressDTO[]>("/api/account/addresses"));

  const remove = async () => {
    if (!deleting) return;
    try {
      await apiFetch(`/api/account/addresses/${deleting.id}`, { method: "DELETE" });
      await reload();
      toast("Address removed");
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Could not remove the address.");
    } finally {
      setDeleting(null);
    }
  };

  const makeDefault = async (address: AddressDTO) => {
    await apiFetch(`/api/account/addresses/${address.id}`, { method: "PATCH", body: { isDefault: true } });
    await reload();
  };

  return (
    <>
      {editing ? (
        <div className="mb-10 border border-line bg-canvas p-6 sm:p-8">
          <p className="mb-6 text-sm font-medium">{editing === "new" ? "New address" : "Edit address"}</p>
          <AddressForm
            address={editing === "new" ? undefined : editing}
            onSaved={async () => {
              setEditing(null);
              await reload();
              toast("Address saved");
            }}
            onCancel={addresses.length ? () => setEditing(null) : undefined}
          />
        </div>
      ) : null}
      <ul className="grid gap-4 md:grid-cols-2">
        {addresses.map((address) => (
          <li key={address.id} className="flex flex-col border border-line bg-canvas p-6">
            <p className="flex items-center gap-2 text-sm font-medium">
              <MapPin className="size-4" strokeWidth={1.5} /> {address.label ?? "Address"}
              {address.isDefault ? <span className="bg-sand px-2 py-0.5 text-[0.625rem] tracking-[0.1em] uppercase">Default</span> : null}
            </p>
            <p className="mt-3 flex-1 text-sm leading-relaxed text-ink-soft">
              {address.fullName}
              <br />
              {address.line1}
              {address.line2 ? `, ${address.line2}` : ""}
              {address.landmark ? (
                <>
                  <br />
                  Near {address.landmark}
                </>
              ) : null}
              <br />
              {address.city}, {address.state} {address.postalCode}
              <br />
              +91 {address.phone}
            </p>
            <div className="mt-5 flex gap-4 text-xs">
              <button type="button" onClick={() => setEditing(address)} className="underline underline-offset-4">
                Edit
              </button>
              {!address.isDefault ? (
                <button type="button" onClick={() => makeDefault(address)} className="underline underline-offset-4">
                  Set as default
                </button>
              ) : null}
              <button type="button" onClick={() => setDeleting(address)} className="text-danger underline underline-offset-4">
                Delete
              </button>
            </div>
          </li>
        ))}
        {!editing ? (
          <li>
            <button type="button" onClick={() => setEditing("new")} className="flex h-full min-h-48 w-full items-center justify-center gap-2 border border-dashed border-line-strong text-sm transition-colors hover:border-ink">
              <Plus className="size-4" strokeWidth={1.5} /> Add an address
            </button>
          </li>
        ) : null}
      </ul>
      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogTitle>Delete this address?</DialogTitle>
          <DialogDescription>Orders already placed keep their delivery details.</DialogDescription>
          <div className="mt-8 flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost">Keep it</Button>
            </DialogClose>
            <Button variant="danger" onClick={remove}>
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
