import "server-only";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import { db } from "@/db";
import { cameras, type Camera } from "@/db/schema";
import { extractBearerToken, hashApiKey } from "@/lib/api-keys";

export function jsonError(status: number, error: string, extra?: Record<string, unknown>, headers?: HeadersInit) {
  return NextResponse.json({ error, ...extra }, { status, headers });
}

export function validationError(err: ZodError) {
  return jsonError(422, "Validation failed", {
    issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  });
}

/** Resolves the camera that owns the Bearer API key, or null. */
export async function authenticateCamera(request: Request): Promise<Camera | null> {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) return null;
  const camera = await db.query.cameras.findFirst({ where: eq(cameras.apiKeyHash, hashApiKey(token)) });
  if (!camera || camera.status === "DISABLED") return null;
  return camera;
}
