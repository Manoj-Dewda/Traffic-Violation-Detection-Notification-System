import { ArrowLeft, Bell, Bot, Mail, MessageSquare, UserCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DefinitionList } from "@/components/definition-list";
import { Evidence } from "@/components/evidence";
import { Plate } from "@/components/plate";
import { ReviewPanel } from "@/components/review-panel";
import { ChallanStatusBadge, ConfidenceMeter, ViolationStatusBadge, ViolationTypeLabel } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import { getNextPendingId, getVehicleHistoryCount, getViolation } from "@/lib/queries/violations";
import { formatDate, formatDateTime, formatINR, timeAgo } from "@/lib/utils";
import { VEHICLE_CLASS_LABELS, VIOLATION_RULES } from "@/lib/violations/catalog";

export async function generateMetadata({ params }: PageProps<"/dashboard/violations/[id]">): Promise<Metadata> {
  const v = await getViolation((await params).id);
  return { title: v ? `${v.reference} · ${v.plateNumber}` : "Violation" };
}

export default async function ViolationDetailPage({ params, searchParams }: PageProps<"/dashboard/violations/[id]">) {
  await requireUser();
  const v = await getViolation((await params).id);
  if (!v) notFound();
  const { reviewed } = await searchParams;
  const justReviewed = reviewed === "confirmed" || reviewed === "rejected";
  const [history, nextId] = await Promise.all([
    getVehicleHistoryCount(v.plateNumber),
    justReviewed ? getNextPendingId(v.id) : Promise.resolve(null),
  ]);
  const rule = VIOLATION_RULES[v.type];
  const meta = v.metadata ?? {};

  return (
    <div className="animate-fade-in space-y-6">
      <div>
        <Link href="/dashboard/violations" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800">
          <ArrowLeft className="size-3.5" /> All violations
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <h1 className="font-mono text-xl font-semibold tracking-tight">{v.reference}</h1>
          <ViolationStatusBadge status={v.status} />
          {v.autoConfirmed && (
            <Badge tone="violet">
              <Bot className="size-3" /> Auto-confirmed
            </Badge>
          )}
        </div>
        <p className="mt-1 text-sm text-slate-500">
          Detected {formatDateTime(v.detectedAt)} at {v.camera.name} ({timeAgo(v.detectedAt)})
        </p>
      </div>

      {justReviewed && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>
            {reviewed === "confirmed"
              ? `Confirmed. e-Challan ${v.challan?.challanNumber ?? ""} issued and the owner has been notified.`
              : "Detection rejected. No challan will be issued."}
          </span>
          {nextId ? (
            <ButtonLink href={`/dashboard/violations/${nextId}`} size="sm" variant="success">
              Next in queue →
            </ButtonLink>
          ) : (
            <span className="text-xs">Review queue is clear.</span>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <Card className="overflow-hidden">
            <Evidence
              imageUrl={v.imageUrl}
              type={v.type}
              plateNumber={v.plateNumber}
              cameraCode={v.camera.code}
              detectedAt={v.detectedAt}
              confidence={v.confidence}
              className="rounded-none"
            />
            <CardBody>
              <DefinitionList
                items={[
                  ["Violation", <ViolationTypeLabel key="t" type={v.type} className="justify-end" />],
                  ["Legal provision", `${rule.section}, Motor Vehicles Act`],
                  ["OCR plate read", <Plate key="p" number={v.plateNumber} />],
                  ["Model confidence", <ConfidenceMeter key="c" value={v.confidence} />],
                  ["Vehicle class (detected)", v.vehicleClass ? VEHICLE_CLASS_LABELS[v.vehicleClass] : "-"],
                  ...(typeof meta.speed_kmph === "number"
                    ? ([["Measured speed", `${meta.speed_kmph} km/h (limit ${v.camera.speedLimitKmph ?? "-"})`]] as [string, string][])
                    : []),
                  ["Camera", <span key="cam" className="font-mono text-xs">{v.camera.code}</span>],
                  ["Location", v.camera.locationName],
                  ["Responsible zone", v.camera.authority?.name ?? "-"],
                  ...(typeof meta.decisionReason === "string" ? ([["Routing decision", meta.decisionReason]] as [string, string][]) : []),
                ]}
              />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Notifications" description="Every message sent for this violation" />
            {v.notifications.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-500">No notifications yet. They are sent when a challan is issued.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {v.notifications.map((n) => (
                  <li key={n.id} className="flex gap-3 px-5 py-3">
                    <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500">
                      {n.channel === "SMS" ? <MessageSquare className="size-3.5" /> : <Mail className="size-3.5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-medium text-slate-800">
                          {n.channel} to {n.recipientType === "VIOLATOR" ? "owner" : "traffic authority"}
                        </span>
                        <span className="font-mono text-slate-500">{n.recipient}</span>
                        <Badge tone={n.status === "SENT" ? "green" : n.status === "FAILED" ? "red" : "gray"}>{n.status.toLowerCase()}</Badge>
                        <span className="ml-auto text-slate-400">{formatDateTime(n.createdAt)}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-sm text-slate-600">{n.subject ?? n.body}</p>
                      {n.error && <p className="mt-1 text-xs text-red-600">{n.error}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-2">
          {v.status === "PENDING_REVIEW" && (
            <Card className="border-amber-200 ring-4 ring-amber-50">
              <CardHeader title="Officer review" description="Check the evidence, correct the plate if needed, then decide." />
              <CardBody>
                <ReviewPanel violationId={v.id} plateNumber={v.plateNumber} registered={Boolean(v.vehicle)} />
              </CardBody>
            </Card>
          )}

          {v.status !== "PENDING_REVIEW" && (
            <Card>
              <CardHeader title="Review outcome" />
              <CardBody>
                <div className="flex items-start gap-3 text-sm">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600">
                    {v.autoConfirmed ? <Bot className="size-4" /> : <UserCheck className="size-4" />}
                  </span>
                  <div>
                    <p className="font-medium text-slate-900">
                      {v.status === "CONFIRMED" ? "Confirmed" : "Rejected"} by {v.autoConfirmed ? "automatic policy" : (v.reviewedBy?.name ?? "officer")}
                    </p>
                    {v.reviewedAt && <p className="text-xs text-slate-500">{formatDateTime(v.reviewedAt)}</p>}
                    {v.reviewNote && <p className="mt-2 rounded-lg bg-slate-50 p-2.5 text-slate-700">&ldquo;{v.reviewNote}&rdquo;</p>}
                  </div>
                </div>
              </CardBody>
            </Card>
          )}

          {v.challan && (
            <Card>
              <CardHeader
                title="e-Challan"
                action={<ChallanStatusBadge status={v.challan.status} dueDate={v.challan.dueDate} />}
              />
              <CardBody>
                <p className="font-mono text-sm font-semibold">{v.challan.challanNumber}</p>
                <p className="tabular mt-1 text-3xl font-semibold tracking-tight">{formatINR(v.challan.amount)}</p>
                {v.challan.amount > rule.fine && <p className="mt-1 text-xs text-amber-700">Includes repeat-offence or heavy-vehicle multiplier</p>}
                <div className="mt-4">
                  <DefinitionList
                    items={[
                      ["Issued", formatDate(v.challan.issuedAt)],
                      ["Due", formatDate(v.challan.dueDate)],
                      ...(v.challan.paidAt ? ([["Paid", formatDateTime(v.challan.paidAt)]] as [string, string][]) : []),
                      ...(v.challan.paymentReference ? ([["Payment ref", <span key="r" className="font-mono text-xs">{v.challan.paymentReference}</span>]] as [string, React.ReactNode][]) : []),
                    ]}
                  />
                </div>
                <Link href={`/dashboard/challans?q=${v.challan.challanNumber}`} className="mt-3 inline-block text-xs font-medium text-brand-600 hover:underline">
                  Manage challan →
                </Link>
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader
              title="Registered vehicle"
              action={history > 1 && <Badge tone="red">{history} violations on record</Badge>}
            />
            <CardBody>
              {v.vehicle ? (
                <>
                  <DefinitionList
                    items={[
                      ["Owner", v.vehicle.ownerName],
                      ["Phone", <span key="ph" className="font-mono text-xs">{v.vehicle.ownerPhone}</span>],
                      ["Email", v.vehicle.ownerEmail ?? "-"],
                      ["Vehicle", [v.vehicle.make, v.vehicle.model].filter(Boolean).join(" ") || VEHICLE_CLASS_LABELS[v.vehicle.vehicleClass]],
                      ["Colour", v.vehicle.color ?? "-"],
                      ["Address", v.vehicle.address ?? "-"],
                    ]}
                  />
                  <Link href={`/dashboard/vehicles/${v.vehicle.id}`} className="mt-3 inline-block text-xs font-medium text-brand-600 hover:underline">
                    Full vehicle history →
                  </Link>
                </>
              ) : (
                <div className="flex items-start gap-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">
                  <Bell className="mt-0.5 size-4 shrink-0" />
                  <p>
                    No vehicle registered with plate <b className="font-mono">{v.plateNumber}</b>. The OCR may have misread it. Correct the plate during
                    review or{" "}
                    <Link href={`/dashboard/vehicles/new?plate=${v.plateNumber}`} className="font-medium underline">
                      register the vehicle
                    </Link>
                    .
                  </p>
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
