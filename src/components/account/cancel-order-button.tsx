"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { apiFetch, ApiError } from "@/lib/api-client";
import { formatMoney } from "@/shared/money";

/** Confirmation dialog for an irreversible action (cancel + refund). */
export function CancelOrderButton({ orderNumber, paid, totalMinor }: { orderNumber: string; paid: boolean; totalMinor: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const cancel = async () => {
    setBusy(true);
    try {
      await apiFetch(`/api/orders/${orderNumber}/cancel`, { method: "POST", body: { reason } });
      toast(paid ? "Order cancelled. Your refund has been initiated." : "Order cancelled.");
      setOpen(false);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "We could not cancel this order.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="w-full">
          Cancel order
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Cancel this order?</DialogTitle>
        <DialogDescription>
          {paid ? `We will refund ${formatMoney(totalMinor)} to your original payment method. Refunds usually arrive in 5–7 working days.` : "Your reserved items will be released."}
        </DialogDescription>
        <label htmlFor="cancel-reason" className="mt-6 block text-xs font-medium text-ink-soft">
          Reason (optional)
        </label>
        <Textarea id="cancel-reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} className="mt-1.5 min-h-20" />
        <div className="mt-6 flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="ghost">Keep order</Button>
          </DialogClose>
          <Button variant="danger" onClick={cancel} loading={busy}>
            Cancel order
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
