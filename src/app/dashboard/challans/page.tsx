import { FileText, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChallanRowActions } from "@/components/challan-row-actions";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { Plate } from "@/components/plate";
import { ChallanStatusBadge } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/form";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { listChallans, parseChallanFilters, REGISTRY_PAGE_SIZE } from "@/lib/queries/registry";
import { cn, formatDate, formatINR, withParams } from "@/lib/utils";
import { VIOLATION_RULES } from "@/lib/violations/catalog";

export const metadata: Metadata = { title: "e-Challans" };

const TABS = [
  { value: undefined, label: "All" },
  { value: "UNPAID", label: "Unpaid" },
  { value: "OVERDUE", label: "Overdue" },
  { value: "PAID", label: "Paid" },
  { value: "CANCELLED", label: "Cancelled" },
] as const;

export default async function ChallansPage({ searchParams }: PageProps<"/dashboard/challans">) {
  await requireUser();
  const params = await searchParams;
  const filters = parseChallanFilters(params);
  const { rows, total, amount, pageCount } = await listChallans(filters);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="e-Challans"
        description={
          <>
            {total.toLocaleString("en-IN")} challans · <span className="tabular font-medium text-slate-700">{formatINR(amount)}</span> total value in view
          </>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
          <nav className="flex gap-1 rounded-lg bg-slate-100 p-1" aria-label="Challan status">
            {TABS.map((t) => {
              const active = filters.status === t.value;
              return (
                <Link
                  key={t.label}
                  href={`/dashboard/challans${withParams(params, { status: t.value, page: undefined })}`}
                  className={cn("rounded-md px-3 py-1 text-xs font-medium", active ? "bg-white text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800")}
                  aria-current={active ? "page" : undefined}
                >
                  {t.label}
                </Link>
              );
            })}
          </nav>
          <form method="get" className="flex gap-2">
            {filters.status && <input type="hidden" name="status" value={filters.status} />}
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <Input name="q" defaultValue={filters.q} placeholder="Challan no. or plate" className="w-60 pl-9" aria-label="Search challans" />
            </div>
            <Button variant="secondary" type="submit">
              Search
            </Button>
          </form>
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={FileText} title="No challans found" />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Challan no.</TH>
                <TH>Vehicle</TH>
                <TH>Owner</TH>
                <TH>Violation</TH>
                <TH className="text-right">Amount</TH>
                <TH>Issued</TH>
                <TH>Due</TH>
                <TH>Status</TH>
                <TH className="text-right">Actions</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((c) => (
                <TR key={c.id}>
                  <TD>
                    <Link href={`/dashboard/violations/${c.violationId}`} className="font-mono text-xs font-medium text-brand-700 hover:underline">
                      {c.challanNumber}
                    </Link>
                  </TD>
                  <TD>
                    <Plate number={c.plateNumber} size="sm" />
                  </TD>
                  <TD>{c.ownerName}</TD>
                  <TD className="text-slate-600">{VIOLATION_RULES[c.violationType].label}</TD>
                  <TD className="tabular text-right font-medium text-slate-900">{formatINR(c.amount)}</TD>
                  <TD className="tabular text-slate-500">{formatDate(c.issuedAt)}</TD>
                  <TD className="tabular text-slate-500">{formatDate(c.dueDate)}</TD>
                  <TD>
                    <ChallanStatusBadge status={c.status} dueDate={c.dueDate} />
                  </TD>
                  <TD className="text-right">
                    {c.status === "UNPAID" ? (
                      <ChallanRowActions challanId={c.id} />
                    ) : c.paidAt ? (
                      <span className="text-xs text-slate-500">Paid {formatDate(c.paidAt)}</span>
                    ) : null}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Pagination page={filters.page} pageCount={pageCount} total={total} pageSize={REGISTRY_PAGE_SIZE} params={params} basePath="/dashboard/challans" />
      </Card>
    </div>
  );
}
