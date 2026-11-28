import {
  ArrowLeftRight,
  Gauge,
  HardHat,
  OctagonAlert,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { ChallanStatus, ViolationStatus, ViolationType } from "@/db/schema";
import { VIOLATION_RULES } from "@/lib/violations/catalog";
import { isOverdue } from "@/lib/violations/decision";
import { cn } from "@/lib/utils";
import { Badge } from "./ui/badge";

export function ViolationStatusBadge({ status }: { status: ViolationStatus }) {
  if (status === "PENDING_REVIEW") return <Badge tone="amber" dot>Pending review</Badge>;
  if (status === "CONFIRMED") return <Badge tone="blue" dot>Confirmed</Badge>;
  return <Badge tone="gray" dot>Rejected</Badge>;
}

export function ChallanStatusBadge({ status, dueDate }: { status: ChallanStatus; dueDate?: Date }) {
  if (status === "PAID") return <Badge tone="green" dot>Paid</Badge>;
  if (status === "CANCELLED") return <Badge tone="gray" dot>Cancelled</Badge>;
  if (dueDate && isOverdue({ status, dueDate })) return <Badge tone="red" dot>Overdue</Badge>;
  return <Badge tone="amber" dot>Unpaid</Badge>;
}

export const VIOLATION_ICONS: Record<ViolationType, LucideIcon> = {
  NO_HELMET: HardHat,
  WRONG_SIDE: ArrowLeftRight,
  RED_LIGHT: OctagonAlert,
  TRIPLE_RIDING: Users,
  OVERSPEEDING: Gauge,
  NO_SEATBELT: ShieldCheck,
};

// Fixed categorical order (validated for colour-vision deficiency); always paired with a text label.
export const VIOLATION_COLORS: Record<ViolationType, string> = {
  NO_HELMET: "#257de0",
  WRONG_SIDE: "#f47230",
  RED_LIGHT: "#00b894",
  TRIPLE_RIDING: "#f2a600",
  OVERSPEEDING: "#ee7fac",
  NO_SEATBELT: "#008a17",
};

export function ViolationTypeLabel({ type, className }: { type: ViolationType; className?: string }) {
  const Icon = VIOLATION_ICONS[type];
  return (
    <span className={cn("inline-flex items-center gap-2 text-slate-800", className)}>
      <span
        className="grid size-6 shrink-0 place-items-center rounded-md"
        style={{ backgroundColor: `${VIOLATION_COLORS[type]}1a`, color: VIOLATION_COLORS[type] }}
      >
        <Icon className="size-3.5" aria-hidden />
      </span>
      {VIOLATION_RULES[type].label}
    </span>
  );
}

export function ConfidenceMeter({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  const color = value >= 0.9 ? "bg-emerald-500" : value >= 0.75 ? "bg-amber-500" : "bg-red-500";
  return (
    <span className="inline-flex items-center gap-2" title={`Model confidence ${pct}%`}>
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-200">
        <span className={cn("block h-full rounded-full", color)} style={{ width: `${pct}%` }} />
      </span>
      <span className="tabular text-xs text-slate-600">{pct}%</span>
    </span>
  );
}

const ONLINE_MS = 5 * 60_000;

export function cameraHealth(c: { status: string; lastSeenAt: Date | null }): "online" | "offline" | "maintenance" | "disabled" {
  if (c.status === "MAINTENANCE") return "maintenance";
  if (c.status === "DISABLED") return "disabled";
  return c.lastSeenAt && Date.now() - c.lastSeenAt.getTime() < ONLINE_MS ? "online" : "offline";
}

export function CameraHealthBadge({ camera }: { camera: { status: string; lastSeenAt: Date | null } }) {
  const h = cameraHealth(camera);
  if (h === "online") return <Badge tone="green" dot>Online</Badge>;
  if (h === "maintenance") return <Badge tone="amber" dot>Maintenance</Badge>;
  if (h === "disabled") return <Badge tone="gray" dot>Disabled</Badge>;
  return <Badge tone="red" dot>Offline</Badge>;
}
