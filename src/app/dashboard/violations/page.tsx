import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { Card } from "@/components/ui/card";
import { ViolationFiltersBar } from "@/components/violation-filters";
import { ViolationsTable } from "@/components/violations-table";
import { requireUser } from "@/lib/auth/dal";
import { listCameraOptions, listViolations, PAGE_SIZE, parseViolationFilters } from "@/lib/queries/violations";

export const metadata: Metadata = { title: "Violations" };

export default async function ViolationsPage({ searchParams }: PageProps<"/dashboard/violations">) {
  await requireUser();
  const params = await searchParams;
  const filters = parseViolationFilters(params);
  const [{ rows, total, pageCount }, cameras] = await Promise.all([listViolations(filters), listCameraOptions()]);

  return (
    <div className="animate-fade-in">
      <PageHeader title="Violations" description="Every detection reported by the edge camera network, with its review outcome." />
      <Card>
        <ViolationFiltersBar filters={filters} cameras={cameras} basePath="/dashboard/violations" params={params} />
        <ViolationsTable rows={rows} />
        <Pagination page={filters.page} pageCount={pageCount} total={total} pageSize={PAGE_SIZE} params={params} basePath="/dashboard/violations" />
      </Card>
    </div>
  );
}
