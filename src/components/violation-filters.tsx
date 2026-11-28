import { Download, Search } from "lucide-react";
import Link from "next/link";
import { VIOLATION_RULES, VIOLATION_TYPES } from "@/lib/violations/catalog";
import type { ViolationFilters } from "@/lib/queries/violations";
import { withParams } from "@/lib/utils";
import { Button, buttonClasses } from "./ui/button";
import { Input, Select } from "./ui/form";

/** Plain GET form: filters live in the URL, so views are shareable and work without JS. */
export function ViolationFiltersBar({
  filters,
  cameras,
  basePath,
  hideStatus,
  params,
}: {
  filters: ViolationFilters;
  cameras: { id: string; code: string; name: string }[];
  basePath: string;
  hideStatus?: boolean;
  params: Record<string, string | string[] | undefined>;
}) {
  return (
    <form method="get" action={basePath} className="flex flex-wrap items-end gap-2 border-b border-slate-100 p-4">
      <div className="relative min-w-52 flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <Input name="q" defaultValue={filters.q} placeholder="Search plate or reference…" className="pl-9" aria-label="Search plate or reference" />
      </div>
      {!hideStatus && (
        <Select name="status" defaultValue={filters.status ?? ""} aria-label="Status" className="w-auto">
          <option value="">All statuses</option>
          <option value="PENDING_REVIEW">Pending review</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="REJECTED">Rejected</option>
        </Select>
      )}
      <Select name="type" defaultValue={filters.type ?? ""} aria-label="Violation type" className="w-auto">
        <option value="">All types</option>
        {VIOLATION_TYPES.map((t) => (
          <option key={t} value={t}>
            {VIOLATION_RULES[t].label}
          </option>
        ))}
      </Select>
      <Select name="camera" defaultValue={filters.camera ?? ""} aria-label="Camera" className="w-auto max-w-56">
        <option value="">All cameras</option>
        {cameras.map((c) => (
          <option key={c.id} value={c.id}>
            {c.code} · {c.name}
          </option>
        ))}
      </Select>
      <Input type="date" name="from" defaultValue={filters.from} aria-label="From date" className="w-auto" />
      <Input type="date" name="to" defaultValue={filters.to} aria-label="To date" className="w-auto" />
      <Button type="submit" variant="secondary">
        Apply
      </Button>
      <Link href={basePath} className="px-2 text-xs font-medium text-slate-500 hover:text-slate-800">
        Reset
      </Link>
      {!hideStatus && (
        <a href={`/api/v1/violations/export${withParams(params, { page: undefined })}`} className={buttonClasses("ghost", "md", "ml-auto")}>
          <Download /> CSV
        </a>
      )}
    </form>
  );
}
