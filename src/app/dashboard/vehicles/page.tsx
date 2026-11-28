import { Car, Plus, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { Plate } from "@/components/plate";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/form";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { listVehicles, REGISTRY_PAGE_SIZE } from "@/lib/queries/registry";
import { formatINR } from "@/lib/utils";
import { VEHICLE_CLASS_LABELS } from "@/lib/violations/catalog";

export const metadata: Metadata = { title: "Vehicles" };

export default async function VehiclesPage({ searchParams }: PageProps<"/dashboard/vehicles">) {
  await requireUser();
  const params = await searchParams;
  const { rows, total, page, q, pageCount } = await listVehicles(params);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Vehicle registry"
        description="Owner records used to match OCR plate reads and deliver challans."
        actions={
          <ButtonLink href="/dashboard/vehicles/new">
            <Plus /> Register vehicle
          </ButtonLink>
        }
      />
      <Card>
        <form method="get" className="flex gap-2 border-b border-slate-100 p-4">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <Input name="q" defaultValue={q} placeholder="Search by plate, owner name or phone" className="pl-9" aria-label="Search vehicles" />
          </div>
          <Button variant="secondary" type="submit">
            Search
          </Button>
        </form>
        {rows.length === 0 ? (
          <EmptyState icon={Car} title="No vehicles found" action={<ButtonLink href="/dashboard/vehicles/new" variant="secondary">Register a vehicle</ButtonLink>} />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Plate</TH>
                <TH>Vehicle</TH>
                <TH>Owner</TH>
                <TH>Phone</TH>
                <TH className="text-right">Violations</TH>
                <TH className="text-right">Unpaid</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map(({ vehicle: v, violationCount, unpaidAmount }) => (
                <TR key={v.id} className="relative">
                  <TD>
                    <Link href={`/dashboard/vehicles/${v.id}`} className="after:absolute after:inset-0" aria-label={`Open ${v.plateNumber}`}>
                      <Plate number={v.plateNumber} size="sm" />
                    </Link>
                  </TD>
                  <TD>
                    <span className="text-slate-800">{[v.make, v.model].filter(Boolean).join(" ") || "-"}</span>
                    <span className="ml-2 text-xs text-slate-400">{VEHICLE_CLASS_LABELS[v.vehicleClass]}</span>
                  </TD>
                  <TD>{v.ownerName}</TD>
                  <TD className="font-mono text-xs text-slate-500">{v.ownerPhone}</TD>
                  <TD className="tabular text-right">
                    {violationCount >= 5 ? <Badge tone="red">{violationCount} · repeat</Badge> : violationCount}
                  </TD>
                  <TD className="tabular text-right font-medium">{unpaidAmount ? <span className="text-red-700">{formatINR(unpaidAmount)}</span> : <span className="text-slate-400">-</span>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Pagination page={page} pageCount={pageCount} total={total} pageSize={REGISTRY_PAGE_SIZE} params={params} basePath="/dashboard/vehicles" />
      </Card>
    </div>
  );
}
