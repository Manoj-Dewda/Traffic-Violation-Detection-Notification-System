import "server-only";
import { db, type Tx } from "@/db";
import { auditLogs } from "@/db/schema";

export interface AuditEntry {
  actorId?: string | null;
  actorLabel: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}

export async function audit(entry: AuditEntry, tx?: Tx): Promise<void> {
  await (tx ?? db).insert(auditLogs).values({
    actorId: entry.actorId ?? null,
    actorLabel: entry.actorLabel,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    details: entry.details,
  });
}
