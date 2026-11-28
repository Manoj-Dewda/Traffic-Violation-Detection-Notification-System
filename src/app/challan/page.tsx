import { Lock, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { ChallanLookup } from "@/components/challan-lookup";
import { PublicHeader } from "@/components/public-header";

export const metadata: Metadata = {
  title: "Check & pay e-Challan",
  description: "Look up traffic e-challans for your vehicle, view the photographic evidence and pay online.",
};

export default function ChallanLookupPage() {
  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6 sm:py-16">
        <p className="text-xs font-semibold tracking-widest text-brand-600 uppercase">Citizen services</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Check & pay your e-Challan</h1>
        <p className="mt-2 text-slate-600">View the evidence captured by traffic cameras and settle fines online in under a minute.</p>
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <ChallanLookup />
        </div>
        <div className="mt-6 grid gap-4 text-sm text-slate-600 sm:grid-cols-2">
          <p className="flex gap-2">
            <Lock className="mt-0.5 size-4 shrink-0 text-slate-400" />
            Your mobile number is used only to verify ownership. Records are never shown without it.
          </p>
          <p className="flex gap-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-slate-400" />
            Every challan is backed by a photo and, for low-confidence detections, reviewed by an officer.
          </p>
        </div>
      </main>
    </div>
  );
}
