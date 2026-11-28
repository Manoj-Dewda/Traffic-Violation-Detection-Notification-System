import { ArrowRight, Banknote, ClipboardCheck, FileWarning, Radar } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { HourlyChart, TrendChart } from "@/components/charts";
import { PageHeader } from "@/components/page-header";
import { Plate } from "@/components/plate";
import { StatCard } from "@/components/stat-card";
import { CameraHealthBadge, VIOLATION_COLORS, ViolationStatusBadge, ViolationTypeLabel } from "@/components/status";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/dal";
import {
  getCameraHealth,
  getDailyTrend,
  getHotspots,
  getHourlyDistribution,
  getOverviewStats,
  getRecentViolations,
  getViolationsByType,
} from "@/lib/queries/dashboard";
import { formatCompactINR, percentChange, timeAgo } from "@/lib/utils";
import { VIOLATION_RULES } from "@/lib/violations/catalog";

export const metadata: Metadata = { title: "Overview" };

export default async function OverviewPage() {
  const user = await requireUser();
  const [stats, trend, byType, hotspots, hourly, recent, cams] = await Promise.all([
    getOverviewStats(),
    getDailyTrend(30),
    getViolationsByType(30),
    getHotspots(30),
    getHourlyDistribution(30),
    getRecentViolations(8),
    getCameraHealth(),
  ]);
  const typeTotal = byType.reduce((a, b) => a + b.count, 0) || 1;
  const maxHotspot = Math.max(1, ...hotspots.map((h) => h.count));
  const firstName = user.name.replace(/^(Insp\.|SI)\s+/, "").split(" ")[0];

  return (
    <div className="animate-fade-in space-y-6">
      <PageHeader
        title={`Good to see you, ${firstName}`}
        description="City-wide enforcement at a glance. Figures cover the last 30 days unless noted."
        actions={
          stats.pendingReview > 0 && (
            <ButtonLink href="/dashboard/review">
              <ClipboardCheck /> Review {stats.pendingReview} pending
            </ButtonLink>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Detections today"
          value={stats.violationsToday.toLocaleString("en-IN")}
          icon={Radar}
          change={percentChange(stats.violationsToday, stats.violationsYesterday)}
          changeGoodWhen="down"
          hint="vs yesterday"
          href="/dashboard/violations"
        />
        <StatCard
          label="Awaiting officer review"
          value={stats.pendingReview}
          icon={ClipboardCheck}
          accent="amber"
          hint={`${Math.round(stats.autoConfirmRate * 100)}% auto-confirmed by AI`}
          href="/dashboard/review"
        />
        <StatCard
          label="Fines collected (30d)"
          value={formatCompactINR(stats.revenue30d)}
          icon={Banknote}
          change={percentChange(stats.revenue30d, stats.revenuePrev30d)}
          hint="vs previous 30d"
          href="/dashboard/challans?status=PAID"
        />
        <StatCard
          label="Outstanding fines"
          value={formatCompactINR(stats.outstandingAmount)}
          icon={FileWarning}
          accent="red"
          hint={`${stats.unpaidCount} unpaid · ${stats.overdueCount} overdue`}
          href="/dashboard/challans?status=OVERDUE"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Detections per day" description="All violation types, IST calendar days" />
          <CardBody className="pt-3">
            <TrendChart data={trend} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="By violation type" description="Share of detections" />
          <CardBody className="space-y-3.5">
            {byType.map((t) => (
              <div key={t.type}>
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-slate-700">
                    <span className="size-2.5 rounded-sm" style={{ backgroundColor: VIOLATION_COLORS[t.type] }} aria-hidden />
                    {VIOLATION_RULES[t.type].label}
                  </span>
                  <span className="tabular text-xs text-slate-500">
                    <b className="font-semibold text-slate-800">{t.count}</b> · {Math.round((t.count / typeTotal) * 100)}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full" style={{ width: `${(t.count / typeTotal) * 100}%`, backgroundColor: VIOLATION_COLORS[t.type] }} />
                </div>
              </div>
            ))}
          </CardBody>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card>
          <CardHeader title="Hotspots" description="Detections per camera location" />
          <CardBody className="space-y-3">
            {hotspots.map((h) => (
              <Link key={h.cameraId} href={`/dashboard/violations?camera=${h.cameraId}`} className="group block">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate text-slate-700 group-hover:text-brand-700">{h.name}</span>
                  <span className="tabular text-xs font-semibold text-slate-800">{h.count}</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-brand-500" style={{ width: `${(h.count / maxHotspot) * 100}%` }} />
                </div>
              </Link>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Time of day" description="Detections by hour (IST): plan patrols around the peaks" />
          <CardBody className="pt-3">
            <HourlyChart data={hourly} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="Camera network"
            description={`${cams.length} edge devices`}
            action={
              <Link href="/dashboard/cameras" className="text-xs font-medium text-brand-600 hover:underline">
                Manage
              </Link>
            }
          />
          <ul className="divide-y divide-slate-100">
            {cams.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm text-slate-800">{c.name}</p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {c.code} · {c.lastSeenAt ? `seen ${timeAgo(c.lastSeenAt)}` : "never connected"}
                  </p>
                </div>
                <CameraHealthBadge camera={c} />
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Latest detections"
          description="Live feed from edge cameras"
          action={
            <Link href="/dashboard/violations" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">
              View all <ArrowRight className="size-3" />
            </Link>
          }
        />
        <ul className="divide-y divide-slate-100">
          {recent.map((v) => (
            <li key={v.id}>
              <Link href={`/dashboard/violations/${v.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 hover:bg-slate-50">
                <Plate number={v.plateNumber} />
                <ViolationTypeLabel type={v.type} className="min-w-44 text-sm" />
                <span className="flex-1 truncate text-sm text-slate-500">{v.camera.locationName}</span>
                <ViolationStatusBadge status={v.status} />
                <span className="w-24 text-right text-xs text-slate-500">{timeAgo(v.detectedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
