import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { cn, withParams } from "@/lib/utils";

export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
  params,
  basePath,
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  params: Record<string, string | string[] | undefined>;
  basePath: string;
}) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const link = (p: number) => `${basePath}${withParams(params, { page: p === 1 ? undefined : p })}`;
  const btn = "inline-flex h-8 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50";
  return (
    <div className="flex items-center justify-between gap-4 border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
      <p className="tabular">
        {total === 0 ? "No results" : <>Showing <b className="text-slate-700">{from}–{to}</b> of <b className="text-slate-700">{total.toLocaleString("en-IN")}</b></>}
      </p>
      <nav className="flex items-center gap-2" aria-label="Pagination">
        {page > 1 ? (
          <Link href={link(page - 1)} className={btn} aria-label="Previous page">
            <ChevronLeft className="size-3.5" /> Prev
          </Link>
        ) : (
          <span className={cn(btn, "pointer-events-none opacity-40")} aria-hidden>
            <ChevronLeft className="size-3.5" /> Prev
          </span>
        )}
        <span className="tabular">
          {page} / {pageCount}
        </span>
        {page < pageCount ? (
          <Link href={link(page + 1)} className={btn} aria-label="Next page">
            Next <ChevronRight className="size-3.5" />
          </Link>
        ) : (
          <span className={cn(btn, "pointer-events-none opacity-40")} aria-hidden>
            Next <ChevronRight className="size-3.5" />
          </span>
        )}
      </nav>
    </div>
  );
}
