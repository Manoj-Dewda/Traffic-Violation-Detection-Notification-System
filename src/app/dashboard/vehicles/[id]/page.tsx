import { ArrowLeft, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Plate } from "@/components/plate";
import { ChallanStatusBadge, ViolationStatusBadge, ViolationTypeLabel } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { FormMessage } from "@/components/ui/form";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { VehicleForm } from "@/components/vehicle-form";
import { requireUser } from "@/lib/auth/dal";
import { getVehicle } from "@/lib/queries/registry";
import { formatDateTime, formatINR } from "@/lib/utils";
import { deleteVehicleAction } from "../actions";

export const metadata: Metadata = { title: "Vehicle" };

export default async function VehicleDetailPage({ params, searchParams }: PageProps<"/dashboard/vehicles/[id]">) {
  const user = await requireUser();
  const vehicle = await getVehicle((await params).id);
  if (!vehicle) notFound();
  const { error } = await searchParams;
  const unpaid = vehicle.violations.reduce((a, v) => a + (v.challan?.status === "UNPAID" ? v.challan.amount : 0), 0);
  const paid = vehicle.violations.reduce((a, v) => a + (v.challan?.status === "PAID" ? v.challan.amount : 0), 0);

  return (
    <div className="animate-fade-in space-y-6">
      <div>
        <Link href="/dashboard/vehicles" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800">
          <ArrowLeft className="size-3.5" /> Vehicle registry
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <Plate number={vehicle.plateNumber} size="lg" />
          <div>
            <p className="font-semibold text-slate-900">{vehicle.ownerName}</p>
            <p className="text-sm text-slate-500">{[vehicle.make, vehicle.model, vehicle.color].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="ml-auto flex gap-6 text-right">
            <div>
              <p className="text-xs text-slate-500">Violations</p>
              <p className="tabular text-lg font-semibold">{vehicle.violations.length}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Unpaid</p>
              <p className="tabular text-lg font-semibold text-red-700">{formatINR(unpaid)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Paid</p>
              <p className="tabular text-lg font-semibold text-emerald-700">{formatINR(paid)}</p>
            </div>
          </div>
        </div>
      </div>
      {error === "has-challans" && <FormMessage tone="error">This vehicle has challans on record and cannot be deleted.</FormMessage>}

      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader title="Violation history" description="Most recent 50" />
          {vehicle.violations.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">Clean record. No violations detected.</p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Violation</TH>
                  <TH>Location</TH>
                  <TH>Detected</TH>
                  <TH>Status</TH>
                  <TH>Challan</TH>
                </tr>
              </THead>
              <TBody>
                {vehicle.violations.map((v) => (
                  <TR key={v.id} className="relative">
                    <TD>
                      <Link href={`/dashboard/violations/${v.id}`} className="after:absolute after:inset-0">
                        <ViolationTypeLabel type={v.type} />
                      </Link>
                    </TD>
                    <TD className="text-slate-500">{v.camera.locationName}</TD>
                    <TD className="tabular text-slate-500">{formatDateTime(v.detectedAt)}</TD>
                    <TD>
                      <ViolationStatusBadge status={v.status} />
                    </TD>
                    <TD>
                      {v.challan ? (
                        <span className="inline-flex items-center gap-2">
                          <span className="tabular text-xs">{formatINR(v.challan.amount)}</span>
                          <ChallanStatusBadge status={v.challan.status} />
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">-</span>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>

        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Registration details" />
            <CardBody>
              <VehicleForm vehicle={vehicle} />
            </CardBody>
          </Card>
          {user.role === "ADMIN" && (
            <Card className="border-red-200">
              <CardHeader title="Danger zone" description="Only vehicles without challans can be removed." />
              <CardBody>
                <form action={deleteVehicleAction}>
                  <input type="hidden" name="id" value={vehicle.id} />
                  <Button variant="danger" size="sm" type="submit">
                    <Trash2 /> Delete vehicle
                  </Button>
                </form>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
