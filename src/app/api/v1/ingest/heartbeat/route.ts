import { NextResponse } from "next/server";
import { authenticateCamera, jsonError, validationError } from "@/lib/api";
import { heartbeatSchema } from "@/lib/validation";
import { touchCamera } from "@/lib/violations/service";

/** Edge devices call this periodically so the dashboard can show camera health. */
export async function POST(request: Request) {
  const camera = await authenticateCamera(request);
  if (!camera) return jsonError(401, "Invalid or missing camera API key");

  const body = await request.json().catch(() => ({}));
  const parsed = heartbeatSchema.safeParse(body);
  if (!parsed.success) return validationError(parsed.error);

  await touchCamera(camera.id, { ...parsed.data, received_at: new Date().toISOString() });
  return NextResponse.json({
    ok: true,
    camera: { code: camera.code, name: camera.name, status: camera.status, speedLimitKmph: camera.speedLimitKmph },
  });
}
