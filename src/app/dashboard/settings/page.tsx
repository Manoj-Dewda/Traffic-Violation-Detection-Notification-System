import type { Metadata } from "next";
import { CreateUserForm } from "@/components/create-user-form";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth/dal";
import { listAuditLogs, listUsers } from "@/lib/queries/registry";
import { formatDateTime, timeAgo } from "@/lib/utils";
import { toggleUserAction } from "./actions";

export const metadata: Metadata = { title: "Users & audit" };

export default async function SettingsPage() {
  const admin = await requireAdmin();
  const [users, logs] = await Promise.all([listUsers(), listAuditLogs(60)]);

  return (
    <div className="animate-fade-in space-y-6">
      <PageHeader title="Users & audit log" description="Manage console access. Every state-changing action in the system is recorded below." />
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Team" description={`${users.length} accounts`} />
          <Table>
            <THead>
              <tr>
                <TH>Name</TH>
                <TH>Role</TH>
                <TH>Last sign-in</TH>
                <TH>Status</TH>
                <TH />
              </tr>
            </THead>
            <TBody>
              {users.map((u) => (
                <TR key={u.id}>
                  <TD>
                    <p className="font-medium text-slate-900">{u.name}</p>
                    <p className="text-xs text-slate-500">{u.email}</p>
                  </TD>
                  <TD>
                    <Badge tone={u.role === "ADMIN" ? "violet" : "blue"}>{u.role.toLowerCase()}</Badge>
                  </TD>
                  <TD className="text-xs text-slate-500">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : "never"}</TD>
                  <TD>{u.active ? <Badge tone="green" dot>Active</Badge> : <Badge tone="gray" dot>Deactivated</Badge>}</TD>
                  <TD className="text-right">
                    {u.id !== admin.id && (
                      <form action={toggleUserAction}>
                        <input type="hidden" name="userId" value={u.id} />
                        <button className="text-xs font-medium text-brand-600 hover:underline">{u.active ? "Deactivate" : "Reactivate"}</button>
                      </form>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
        <Card>
          <CardHeader title="Add team member" />
          <CardBody>
            <CreateUserForm />
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Audit trail" description="Latest 60 events: who did what, and when" />
        <Table>
          <THead>
            <tr>
              <TH>When</TH>
              <TH>Actor</TH>
              <TH>Action</TH>
              <TH>Details</TH>
            </tr>
          </THead>
          <TBody>
            {logs.map((l) => (
              <TR key={l.id}>
                <TD className="tabular text-xs text-slate-500">{formatDateTime(l.createdAt)}</TD>
                <TD className="text-xs">{l.actorLabel}</TD>
                <TD>
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">{l.action}</code>
                </TD>
                <TD className="max-w-lg truncate font-mono text-[11px] text-slate-500">
                  {l.details ? Object.entries(l.details).map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : v}`).join("  ") : ""}
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
