import { formatPlate } from "@/lib/plates";
import { cn } from "@/lib/utils";

/** Renders a registration number styled like an Indian high-security plate. */
export function Plate({ number, size = "md", className }: { number: string; size?: "sm" | "md" | "lg"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-stretch overflow-hidden rounded-[5px] border-[1.5px] border-slate-900 bg-white font-mono font-bold tracking-wider text-slate-900 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.8)]",
        size === "sm" && "text-[11px]",
        size === "md" && "text-xs",
        size === "lg" && "text-xl",
        className,
      )}
    >
      <span
        className={cn(
          "flex flex-col items-center justify-center bg-[#1f3fae] font-sans font-semibold tracking-normal text-white",
          size === "lg" ? "px-1.5 text-[9px]" : "px-1 text-[6px]",
        )}
        aria-hidden
      >
        IND
      </span>
      <span className={cn("whitespace-nowrap", size === "lg" ? "px-3 py-1.5" : "px-1.5 py-0.5")}>{formatPlate(number)}</span>
    </span>
  );
}
