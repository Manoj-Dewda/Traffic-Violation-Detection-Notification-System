"use client";

import { Ban, Check, LoaderCircle, MoreHorizontal } from "lucide-react";
import { useActionState, useEffect, useRef, useState } from "react";
import { cancelAction, markPaidAction, type ChallanActionState } from "@/app/dashboard/challans/actions";
import { Button } from "./ui/button";
import { Input } from "./ui/form";

/** Inline actions for an unpaid challan: record a counter payment or cancel. */
export function ChallanRowActions({ challanId }: { challanId: string }) {
  const [open, setOpen] = useState<null | "paid" | "cancel">(null);
  const [paidState, markPaid, paying] = useActionState<ChallanActionState, FormData>(markPaidAction, {});
  const [cancelState, cancel, cancelling] = useActionState<ChallanActionState, FormData>(cancelAction, {});
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (paidState.ok || cancelState.ok) return <span className="text-xs text-slate-500">Updated</span>;

  return (
    <div className="relative inline-flex gap-1" ref={ref}>
      <Button size="sm" variant="secondary" onClick={() => setOpen(open === "paid" ? null : "paid")}>
        <Check /> Mark paid
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setOpen(open === "cancel" ? null : "cancel")} aria-label="Cancel challan" title="Cancel challan">
        <MoreHorizontal />
      </Button>
      {open && (
        <div className="absolute top-full right-0 z-20 mt-1 w-72 animate-fade-in rounded-xl border border-slate-200 bg-white p-3 text-left shadow-lg">
          {open === "paid" ? (
            <form action={markPaid} className="space-y-2">
              <input type="hidden" name="challanId" value={challanId} />
              <p className="text-xs font-medium text-slate-700">Record counter / cash payment</p>
              <Input name="paymentReference" placeholder="Receipt no. (optional)" />
              {paidState.error && <p className="text-xs text-red-600">{paidState.error}</p>}
              <Button size="sm" variant="success" className="w-full" disabled={paying}>
                {paying ? <LoaderCircle className="animate-spin" /> : <Check />} Confirm payment
              </Button>
            </form>
          ) : (
            <form action={cancel} className="space-y-2">
              <input type="hidden" name="challanId" value={challanId} />
              <p className="text-xs font-medium text-slate-700">Cancel this challan</p>
              <Input name="reason" placeholder="Reason, e.g. court waiver" required minLength={3} />
              {cancelState.error && <p className="text-xs text-red-600">{cancelState.error}</p>}
              <Button size="sm" variant="danger" className="w-full" disabled={cancelling}>
                {cancelling ? <LoaderCircle className="animate-spin" /> : <Ban />} Cancel challan
              </Button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
