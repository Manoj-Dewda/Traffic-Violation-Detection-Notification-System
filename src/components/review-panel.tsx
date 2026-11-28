"use client";

import { Check, LoaderCircle, X } from "lucide-react";
import { useActionState, useState } from "react";
import { confirmAction, rejectAction, type ReviewState } from "@/app/dashboard/violations/actions";
import { Button } from "./ui/button";
import { Field, FormMessage, Input, Textarea } from "./ui/form";

const REJECT_REASONS = ["Plate unreadable in evidence", "False positive", "Emergency / exempt vehicle", "Duplicate report"];

export function ReviewPanel({ violationId, plateNumber, registered }: { violationId: string; plateNumber: string; registered: boolean }) {
  const [confirmState, confirm, confirming] = useActionState<ReviewState, FormData>(confirmAction, {});
  const [rejectState, reject, rejecting] = useActionState<ReviewState, FormData>(rejectAction, {});
  const [mode, setMode] = useState<"confirm" | "reject">("confirm");
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-sm font-medium" role="tablist">
        {(["confirm", "reject"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={mode === m ? "rounded-md bg-white py-1.5 text-slate-900 shadow-xs" : "py-1.5 text-slate-500 hover:text-slate-700"}
          >
            {m === "confirm" ? "Confirm & issue" : "Reject"}
          </button>
        ))}
      </div>

      {mode === "confirm" ? (
        <form action={confirm} className="space-y-3">
          <input type="hidden" name="violationId" value={violationId} />
          {confirmState.error && <FormMessage tone="error">{confirmState.error}</FormMessage>}
          <Field
            label="Registration number"
            htmlFor="plateNumber"
            hint={registered ? "OCR read matches a registered vehicle. Correct it if the photo shows otherwise." : "OCR read is not in the registry. Correct the plate from the evidence photo."}
          >
            <Input id="plateNumber" name="plateNumber" defaultValue={plateNumber} className="font-mono uppercase" autoComplete="off" />
          </Field>
          <Field label="Note (optional)" htmlFor="confirm-note">
            <Textarea id="confirm-note" name="note" rows={2} placeholder="Visible in frame 3, rider without helmet" />
          </Field>
          <Button type="submit" variant="success" className="w-full" disabled={confirming}>
            {confirming ? <LoaderCircle className="animate-spin" /> : <Check />} Confirm violation & issue e-challan
          </Button>
        </form>
      ) : (
        <form action={reject} className="space-y-3">
          <input type="hidden" name="violationId" value={violationId} />
          {rejectState.error && <FormMessage tone="error">{rejectState.error}</FormMessage>}
          <Field label="Reason" htmlFor="reject-note">
            <Textarea id="reject-note" name="note" rows={3} required minLength={3} placeholder="Why is this not a violation?" />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {REJECT_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                className="rounded-full border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                onClick={() => {
                  const el = document.getElementById("reject-note") as HTMLTextAreaElement | null;
                  if (el) el.value = r;
                }}
              >
                {r}
              </button>
            ))}
          </div>
          <Button type="submit" variant="danger" className="w-full" disabled={rejecting}>
            {rejecting ? <LoaderCircle className="animate-spin" /> : <X />} Reject detection
          </Button>
        </form>
      )}
    </div>
  );
}
