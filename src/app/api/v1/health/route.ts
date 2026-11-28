import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { features } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Liveness + dependency check for uptime monitors. */
export async function GET() {
  const started = Date.now();
  try {
    await db.execute(sql`select 1`);
    return NextResponse.json({
      status: "ok",
      database: { ok: true, latencyMs: Date.now() - started },
      integrations: { sms: features.sms, email: features.email, blobStorage: features.blob },
      version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "dev",
    });
  } catch {
    return NextResponse.json({ status: "degraded", database: { ok: false } }, { status: 503 });
  }
}
