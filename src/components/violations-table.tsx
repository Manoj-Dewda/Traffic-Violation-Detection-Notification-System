import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { listViolations } from "@/lib/queries/violations";
import { formatDateTime } from "@/lib/utils";
import { EmptyState } from "./empty-state";
import { Plate } from "./plate";
import { ChallanStatusBadge, ConfidenceMeter, ViolationStatusBadge, ViolationTypeLabel } from "./status";
import { Table, TBody, TD, TH, THead, TR } from "./ui/table";

type Row = Awaited<ReturnType<typeof listViolations>>["rows"][number];

export function ViolationsTable({ rows, emptyTitle = "No violations match these filters" }: { rows: Row[]; emptyTitle?: string }) {
  if (rows.length === 0) return <EmptyState icon={TriangleAlert} title={emptyTitle} description="Try widening the date range or clearing filters." />;
  return (
    <Table>
      <THead>
        <tr>
          <TH>Reference</TH>
          <TH>Vehicle</TH>
          <TH>Violation</TH>
          <TH>Location</TH>
          <TH>Detected</TH>
          <TH>Confidence</TH>
          <TH>Status</TH>
          <TH>Challan</TH>
        </tr>
      </THead>
      <TBody>
        {rows.map((v) => (
          <TR key={v.id} className="relative">
            <TD>
              <Link href={`/dashboard/violations/${v.id}`} className="font-mono text-xs font-medium text-brand-700 after:absolute after:inset-0 hover:underline">
                {v.reference}
              </Link>
            </TD>
            <TD>
              <Plate number={v.plateNumber} size="sm" />
            </TD>
            <TD>
              <ViolationTypeLabel type={v.type} />
            </TD>
            <TD className="text-slate-500">
              {v.camera.locationName} <span className="font-mono text-[11px] text-slate-400">{v.camera.code}</span>
            </TD>
            <TD className="tabular text-slate-500">{formatDateTime(v.detectedAt)}</TD>
            <TD>
              <ConfidenceMeter value={v.confidence} />
            </TD>
            <TD>
              <ViolationStatusBadge status={v.status} />
            </TD>
            <TD>{v.challan ? <ChallanStatusBadge status={v.challan.status} /> : <span className="text-xs text-slate-400">-</span>}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
