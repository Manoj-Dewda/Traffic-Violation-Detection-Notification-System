import { getCurrentUser } from "@/lib/auth/dal";
import { jsonError } from "@/lib/api";
import { exportViolations, parseViolationFilters } from "@/lib/queries/violations";
import { VIOLATION_RULES } from "@/lib/violations/catalog";

function csvCell(value: unknown): string {
  const s = value == null ? "" : String(value);
  // Quote everything and neutralise spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** CSV export of the violations list with the same filters as the UI. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return jsonError(401, "Unauthorized");

  const params = Object.fromEntries(new URL(request.url).searchParams);
  const rows = await exportViolations(parseViolationFilters(params));

  const header = ["Reference", "Detected At (UTC)", "Plate", "Violation", "Camera", "Location", "Confidence", "Status", "Auto Confirmed", "Challan", "Challan Status", "Fine (INR)"];
  const lines = rows.map((v) =>
    [
      v.reference,
      v.detectedAt.toISOString(),
      v.plateNumber,
      VIOLATION_RULES[v.type].label,
      v.camera.code,
      v.camera.locationName,
      v.confidence.toFixed(3),
      v.status,
      v.autoConfirmed ? "yes" : "no",
      v.challan?.challanNumber,
      v.challan?.status,
      v.challan?.amount,
    ]
      .map(csvCell)
      .join(","),
  );
  const body = "﻿" + [header.map(csvCell).join(","), ...lines].join("\r\n");
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="violations-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
