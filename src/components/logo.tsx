import { cn } from "@/lib/utils";

export function Logo({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span className="relative grid size-8 place-items-center rounded-lg bg-gradient-to-br from-brand-500 to-brand-700 shadow-sm">
        <svg viewBox="0 0 24 24" className="size-[18px] text-white" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3Z" />
          <circle cx="12" cy="11" r="2.6" fill="currentColor" stroke="none" />
          <path d="M7.5 11c1.2-2 2.8-3 4.5-3s3.3 1 4.5 3c-1.2 2-2.8 3-4.5 3s-3.3-1-4.5-3Z" />
        </svg>
      </span>
      <span className={cn("text-[15px] font-semibold tracking-tight", inverted ? "text-white" : "text-slate-900")}>
        Sentinel
      </span>
    </span>
  );
}
