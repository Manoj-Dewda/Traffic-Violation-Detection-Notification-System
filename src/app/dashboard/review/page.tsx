import { ClipboardCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { Evidence } from "@/components/evidence";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { Plate } from "@/components/plate";
import { ConfidenceMeter, ViolationTypeLabel } from "@/components/status";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import { listViolations, parseViolationFilters } from "@/lib/queries/violations";
import { timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Review queue" };
const PER_PAGE = 12;

export default async function ReviewQueuePage({ searchParams }: PageProps<"/dashboard/review">) {
  await requireUser();
  const params = await searchParams;
  const filters = { ...parseViolationFilters(params), status: "PENDING_REVIEW" as const };
  const { rows, total, pageCount } = await listViolations(filters, PER_PAGE);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Review queue"
        description="Detections the system was not confident enough to act on alone: low model confidence, unregistered plates or cameras in maintenance. Confirm to issue a challan, or reject."
      />
      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={ClipboardCheck} title="Queue is clear" description="New low-confidence detections will appear here as cameras report them." />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map((v) => {
              const reason = typeof v.metadata?.decisionReason === "string" ? v.metadata.decisionReason : null;
              return (
                <Link
                  key={v.id}
                  href={`/dashboard/violations/${v.id}`}
                  className="group overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs transition hover:-translate-y-0.5 hover:shadow-md"
                >
                  <Evidence
                    imageUrl={v.imageUrl}
                    type={v.type}
                    plateNumber={v.plateNumber}
                    cameraCode={v.camera.code}
                    detectedAt={v.detectedAt}
                    confidence={v.confidence}
                    className="rounded-none"
                  />
                  <div className="space-y-2.5 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <Plate number={v.plateNumber} />
                      <span className="text-xs text-slate-500">{timeAgo(v.detectedAt)}</span>
                    </div>
                    <ViolationTypeLabel type={v.type} className="text-sm" />
                    <div className="flex items-center justify-between gap-2">
                      <ConfidenceMeter value={v.confidence} />
                      {!v.vehicleId && <Badge tone="red">Unregistered plate</Badge>}
                    </div>
                    {reason && <p className="line-clamp-1 text-xs text-slate-500">{reason}</p>}
                  </div>
                </Link>
              );
            })}
          </div>
          <Card className="mt-4">
            <Pagination page={filters.page} pageCount={pageCount} total={total} pageSize={PER_PAGE} params={params} basePath="/dashboard/review" />
          </Card>
        </>
      )}
    </div>
  );
}
