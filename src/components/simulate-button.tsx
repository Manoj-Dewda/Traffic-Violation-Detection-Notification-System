"use client";

import { LoaderCircle, Zap } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { simulateDetectionAction, type SimulateState } from "@/app/dashboard/cameras/actions";
import { Button } from "./ui/button";

export function SimulateButton({ cameraId }: { cameraId: string }) {
  const [state, action, pending] = useActionState<SimulateState, FormData>(simulateDetectionAction, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="cameraId" value={cameraId} />
      <Button size="sm" variant="secondary" className="w-full" disabled={pending}>
        {pending ? <LoaderCircle className="animate-spin" /> : <Zap />} Simulate detection
      </Button>
      {state.message && (
        <p className="animate-fade-in text-xs text-slate-600" role="status">
          {state.message}{" "}
          {state.violationId && (
            <Link href={`/dashboard/violations/${state.violationId}`} className="font-medium text-brand-600 hover:underline">
              Open →
            </Link>
          )}
        </p>
      )}
      {state.error && <p className="text-xs text-red-600">{state.error}</p>}
    </form>
  );
}
