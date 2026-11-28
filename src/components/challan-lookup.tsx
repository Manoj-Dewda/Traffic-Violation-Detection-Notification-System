"use client";

import { ArrowRight, LoaderCircle, Search } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { lookupAction, type LookupState } from "@/app/challan/actions";
import type { ViolationType } from "@/db/schema";
import { formatDate, formatINR } from "@/lib/utils";
import { VIOLATION_RULES } from "@/lib/violations/catalog";
import { Plate } from "./plate";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Field, FormMessage, Input } from "./ui/form";

export function ChallanLookup() {
  const [state, action, pending] = useActionState<LookupState, FormData>(lookupAction, {});
  const err = state.fieldErrors ?? {};
  const unpaid = state.results?.filter((r) => r.status === "UNPAID") ?? [];

  return (
    <div className="space-y-6">
      <form action={action} className="grid gap-4 sm:grid-cols-[1.4fr_1fr_auto] sm:items-start">
        <Field label="Vehicle registration number" htmlFor="plateNumber" error={err.plateNumber}>
          <Input id="plateNumber" name="plateNumber" placeholder="UP32AB1234" className="h-11 font-mono text-base uppercase" required autoComplete="off" />
        </Field>
        <Field label="Last 4 digits of registered mobile" htmlFor="phoneLast4" error={err.phoneLast4}>
          <Input id="phoneLast4" name="phoneLast4" placeholder="••••" inputMode="numeric" maxLength={4} pattern="\d{4}" className="h-11 font-mono text-base tracking-[0.3em]" required />
        </Field>
        <Button type="submit" size="lg" className="sm:mt-[22px]" disabled={pending}>
          {pending ? <LoaderCircle className="animate-spin" /> : <Search />} Find challans
        </Button>
      </form>

      {state.error && <FormMessage tone="error">{state.error}</FormMessage>}

      {state.results && (
        <div className="animate-fade-in space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <Plate number={state.plate!} />
            <span className="text-sm text-slate-600">
              {state.results.length === 0
                ? "No challans on record. Drive safe!"
                : `${state.results.length} challan${state.results.length > 1 ? "s" : ""} · ${unpaid.length} unpaid (${formatINR(unpaid.reduce((a, r) => a + r.amount, 0))})`}
            </span>
          </div>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
            {state.results.map((r) => (
              <li key={r.challanNumber}>
                <Link href={r.href} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-slate-50">
                  <span className="font-mono text-xs font-semibold text-slate-800">{r.challanNumber}</span>
                  <span className="flex-1 text-sm text-slate-600">
                    {VIOLATION_RULES[r.violationType as ViolationType].label} · {r.location} · {formatDate(r.detectedAt)}
                  </span>
                  <span className="tabular text-sm font-semibold">{formatINR(r.amount)}</span>
                  {r.status === "PAID" ? (
                    <Badge tone="green">Paid</Badge>
                  ) : new Date(r.dueDate) < new Date() ? (
                    <Badge tone="red">Overdue</Badge>
                  ) : (
                    <Badge tone="amber">Due {formatDate(r.dueDate)}</Badge>
                  )}
                  <ArrowRight className="size-4 text-slate-400" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
