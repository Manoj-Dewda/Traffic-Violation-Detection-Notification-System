import { CheckCircle2, CreditCard, Landmark, Smartphone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DefinitionList } from "@/components/definition-list";
import { Evidence } from "@/components/evidence";
import { Plate } from "@/components/plate";
import { PublicHeader } from "@/components/public-header";
import { ChallanStatusBadge } from "@/components/status";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form";
import { verifyChallanAccessToken } from "@/lib/challan-token";
import { features } from "@/lib/env";
import { getPublicChallan } from "@/lib/queries/registry";
import { formatDate, formatDateTime, formatINR, maskName } from "@/lib/utils";
import { VEHICLE_CLASS_LABELS, VIOLATION_RULES } from "@/lib/violations/catalog";
import { payAction } from "../actions";

export const metadata: Metadata = { title: "e-Challan", robots: { index: false } };

export default async function PublicChallanPage({ params, searchParams }: PageProps<"/challan/[number]">) {
  let number: string;
  try {
    number = decodeURIComponent((await params).number);
  } catch {
    notFound();
  }
  const { t, paid, error } = await searchParams;
  const token = typeof t === "string" ? t : undefined;
  if (!verifyChallanAccessToken(number, token)) notFound();

  const c = await getPublicChallan(number);
  if (!c) notFound();
  const rule = VIOLATION_RULES[c.violation.type];
  const overdue = c.status === "UNPAID" && c.dueDate < new Date();

  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <Link href="/challan" className="text-xs font-medium text-slate-500 hover:text-slate-800">
          ← Look up another vehicle
        </Link>
        {paid === "1" && c.status === "PAID" && (
          <div className="mt-4">
            <FormMessage tone="success">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="size-4" /> Payment successful. Reference {c.paymentReference}. A receipt has been sent by SMS.
              </span>
            </FormMessage>
          </div>
        )}
        {error === "rate" && (
          <div className="mt-4">
            <FormMessage tone="error">Too many payment attempts. Please wait a few minutes.</FormMessage>
          </div>
        )}

        <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 bg-slate-50 px-6 py-4">
            <div>
              <p className="text-xs text-slate-500">e-Challan</p>
              <p className="font-mono text-lg font-semibold">{c.challanNumber}</p>
            </div>
            <ChallanStatusBadge status={c.status} dueDate={c.dueDate} />
          </div>

          <div className="grid gap-8 p-6 md:grid-cols-2">
            <div className="space-y-4">
              <Evidence
                imageUrl={c.violation.imageUrl}
                type={c.violation.type}
                plateNumber={c.vehicle.plateNumber}
                cameraCode={c.violation.camera.code}
                detectedAt={c.violation.detectedAt}
                confidence={c.violation.confidence}
              />
              <DefinitionList
                items={[
                  ["Vehicle", <Plate key="p" number={c.vehicle.plateNumber} />],
                  ["Registered owner", maskName(c.vehicle.ownerName)],
                  ["Vehicle", [c.vehicle.make, c.vehicle.model].filter(Boolean).join(" ") || VEHICLE_CLASS_LABELS[c.vehicle.vehicleClass]],
                  ["Violation", rule.label],
                  ["Provision", `${rule.section}, Motor Vehicles Act`],
                  ["Location", `${c.violation.camera.name}, ${c.violation.camera.locationName}`],
                  ["Date & time", formatDateTime(c.violation.detectedAt)],
                  ["Case reference", <span key="r" className="font-mono text-xs">{c.violation.reference}</span>],
                ]}
              />
            </div>

            <div>
              <div className="rounded-xl border border-slate-200 p-5">
                <p className="text-sm text-slate-500">Fine amount</p>
                <p className="tabular mt-1 text-4xl font-semibold tracking-tight">{formatINR(c.amount)}</p>
                <p className={`mt-1 text-sm ${overdue ? "font-medium text-red-600" : "text-slate-500"}`}>
                  {c.status === "PAID" ? `Paid on ${formatDate(c.paidAt!)}` : `${overdue ? "Overdue since" : "Due by"} ${formatDate(c.dueDate)}`}
                </p>

                {c.status === "UNPAID" && !features.demo ? (
                  <p className="mt-6 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">
                    Online payment is not enabled on this deployment. Pay at any traffic police office quoting challan number{" "}
                    <span className="font-mono font-semibold">{c.challanNumber}</span>.
                  </p>
                ) : c.status === "UNPAID" ? (
                  <form action={payAction} className="mt-6 space-y-3">
                    <input type="hidden" name="challanNumber" value={c.challanNumber} />
                    <input type="hidden" name="token" value={token} />
                    <fieldset>
                      <legend className="mb-2 text-xs font-medium text-slate-700">Payment method</legend>
                      <div className="grid gap-2">
                        {[
                          { v: "UPI", label: "UPI", icon: Smartphone, hint: "GPay, PhonePe, Paytm, BHIM" },
                          { v: "CARD", label: "Debit / credit card", icon: CreditCard, hint: "Visa, Mastercard, RuPay" },
                          { v: "NETBANKING", label: "Net banking", icon: Landmark, hint: "All major banks" },
                        ].map((m, i) => (
                          <label key={m.v} className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 has-checked:border-brand-500 has-checked:bg-brand-50">
                            <input type="radio" name="method" value={m.v} defaultChecked={i === 0} className="accent-brand-600" />
                            <m.icon className="size-4 text-slate-500" />
                            <span className="text-sm font-medium">{m.label}</span>
                            <span className="ml-auto text-xs text-slate-400">{m.hint}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <Button type="submit" size="lg" className="w-full">
                      Pay {formatINR(c.amount)}
                    </Button>
                    <p className="text-center text-[11px] text-slate-400">Demo gateway: no real money is charged.</p>
                  </form>
                ) : c.status === "PAID" ? (
                  <div className="mt-6 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">
                    <p className="flex items-center gap-2 font-medium">
                      <CheckCircle2 className="size-4" /> Settled
                    </p>
                    <p className="mt-1 font-mono text-xs">Ref {c.paymentReference}</p>
                  </div>
                ) : (
                  <p className="mt-6 rounded-lg bg-slate-50 p-4 text-sm text-slate-600">This challan has been cancelled. No payment is due.</p>
                )}
              </div>
              <p className="mt-4 text-xs leading-relaxed text-slate-500">
                Disputing this challan? Contact the traffic police zone named on the camera location with your challan number. Detections are retained
                with their evidence for audit.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
