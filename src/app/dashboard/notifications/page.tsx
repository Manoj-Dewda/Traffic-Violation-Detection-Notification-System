import { Bell, Mail, MessageSquare } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { features } from "@/lib/env";
import { listNotifications } from "@/lib/queries/registry";
import { cn, formatDateTime, withParams } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications" };

export default async function NotificationsPage({ searchParams }: PageProps<"/dashboard/notifications">) {
  await requireUser();
  const params = await searchParams;
  const { rows, total, page, status, stats, pageCount } = await listNotifications(params);
  const statOf = (s: string) => stats.find((x) => x.status === s)?.n ?? 0;

  return (
    <div className="animate-fade-in">
      <PageHeader title="Notification log" description="Delivery record of every SMS and email sent to vehicle owners and traffic authorities." />

      <div className="mb-4 flex flex-wrap gap-2 text-xs">
        <Badge tone={features.sms ? "green" : "gray"}>SMS (Twilio): {features.sms ? "live" : "simulated"}</Badge>
        <Badge tone={features.email ? "green" : "gray"}>Email (Resend): {features.email ? "live" : "simulated"}</Badge>
        {!features.sms && <span className="text-slate-500">Add provider credentials in the environment to send real messages.</span>}
      </div>

      <Card>
        <nav className="flex gap-1 border-b border-slate-100 p-4" aria-label="Delivery status">
          {[undefined, "SENT", "SIMULATED", "FAILED"].map((s) => (
            <Link
              key={s ?? "all"}
              href={`/dashboard/notifications${withParams(params, { status: s, page: undefined })}`}
              className={cn(
                "rounded-md px-3 py-1 text-xs font-medium",
                status === s ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100",
              )}
            >
              {s ? `${s[0]}${s.slice(1).toLowerCase()} (${statOf(s)})` : "All"}
            </Link>
          ))}
        </nav>
        {rows.length === 0 ? (
          <EmptyState icon={Bell} title="No notifications" />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Channel</TH>
                <TH>Recipient</TH>
                <TH>Message</TH>
                <TH>Challan</TH>
                <TH>Status</TH>
                <TH>Sent</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((n) => (
                <TR key={n.id}>
                  <TD>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                      {n.channel === "SMS" ? <MessageSquare className="size-3.5 text-slate-400" /> : <Mail className="size-3.5 text-slate-400" />}
                      {n.channel}
                    </span>
                  </TD>
                  <TD>
                    <p className="font-mono text-xs">{n.recipient}</p>
                    <p className="text-[11px] text-slate-400">{n.recipientType === "VIOLATOR" ? "Vehicle owner" : "Traffic authority"}</p>
                  </TD>
                  <TD className="max-w-md truncate whitespace-nowrap text-slate-600" title={n.body}>
                    {n.subject ?? n.body}
                  </TD>
                  <TD>
                    {n.violationId ? (
                      <Link href={`/dashboard/violations/${n.violationId}`} className="font-mono text-xs text-brand-700 hover:underline">
                        {n.challan?.challanNumber ?? "view"}
                      </Link>
                    ) : (
                      "-"
                    )}
                  </TD>
                  <TD>
                    <Badge tone={n.status === "SENT" ? "green" : n.status === "FAILED" ? "red" : "gray"} title={n.error ?? undefined}>
                      {n.status.toLowerCase()}
                    </Badge>
                  </TD>
                  <TD className="tabular text-xs text-slate-500">{formatDateTime(n.createdAt)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <Pagination page={page} pageCount={pageCount} total={total} pageSize={25} params={params} basePath="/dashboard/notifications" />
      </Card>
    </div>
  );
}
