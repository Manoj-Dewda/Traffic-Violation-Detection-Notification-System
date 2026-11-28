import type { LucideIcon } from "lucide-react";
import { TrendingDown, TrendingUp } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  icon: Icon,
  change,
  changeGoodWhen = "up",
  hint,
  href,
  accent,
}: {
  label: string;
  value: ReactNode;
  icon: LucideIcon;
  change?: number | null;
  changeGoodWhen?: "up" | "down";
  hint?: ReactNode;
  href?: string;
  accent?: "amber" | "red";
}) {
  const good = change == null ? null : changeGoodWhen === "up" ? change >= 0 : change <= 0;
  const body = (
    <>
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <span
          className={cn(
            "grid size-8 place-items-center rounded-lg",
            accent === "amber" ? "bg-amber-50 text-amber-600" : accent === "red" ? "bg-red-50 text-red-600" : "bg-brand-50 text-brand-600",
          )}
        >
          <Icon className="size-4" aria-hidden />
        </span>
      </div>
      <p className="tabular mt-2 text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
      <div className="mt-1 flex items-center gap-2 text-xs">
        {change != null && (
          <span className={cn("inline-flex items-center gap-0.5 font-medium", good ? "text-emerald-600" : "text-red-600")}>
            {change >= 0 ? <TrendingUp className="size-3.5" aria-hidden /> : <TrendingDown className="size-3.5" aria-hidden />}
            {Math.abs(change) > 999 ? "999+" : Math.abs(change).toFixed(0)}%
          </span>
        )}
        {hint && <span className="text-slate-500">{hint}</span>}
      </div>
    </>
  );
  const cls = "block rounded-xl border border-slate-200 bg-white p-5 shadow-xs";
  return href ? (
    <Link href={href} className={cn(cls, "transition-shadow hover:shadow-md")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
