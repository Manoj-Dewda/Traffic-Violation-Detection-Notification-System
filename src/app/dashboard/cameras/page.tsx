import { MapPin } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CreateCameraForm, RotateKeyButton } from "@/components/camera-forms";
import { PageHeader } from "@/components/page-header";
import { SimulateButton } from "@/components/simulate-button";
import { CameraHealthBadge } from "@/components/status";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { requireUser } from "@/lib/auth/dal";
import { features } from "@/lib/env";
import { listAuthorities, listCameras } from "@/lib/queries/registry";
import { timeAgo } from "@/lib/utils";
import { setCameraStatusAction } from "./actions";

export const metadata: Metadata = { title: "Cameras" };

export default async function CamerasPage() {
  const user = await requireUser();
  const isAdmin = user.role === "ADMIN";
  const demo = features.demo;
  const [rows, authorities] = await Promise.all([listCameras(), listAuthorities()]);

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Edge camera network"
        description="Each camera runs the detector locally and authenticates to the ingest API with its own revocable key."
        actions={isAdmin && <CreateCameraForm authorities={authorities} />}
      />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map(({ camera: c, authorityName, violations7d, total }) => {
          const hb = c.lastHeartbeat as { fps?: number; version?: string; queue_size?: number } | null;
          return (
            <Card key={c.id} className="flex flex-col">
              <CardHeader
                title={c.name}
                description={<span className="font-mono">{c.code}</span>}
                action={<CameraHealthBadge camera={c} />}
              />
              <CardBody className="flex-1 space-y-4">
                <p className="flex items-center gap-1.5 text-sm text-slate-600">
                  <MapPin className="size-3.5 text-slate-400" /> {c.locationName}
                  {c.latitude != null && c.longitude != null && (
                    <a
                      className="ml-auto text-xs text-brand-600 hover:underline"
                      href={`https://www.openstreetmap.org/?mlat=${c.latitude}&mlon=${c.longitude}#map=17/${c.latitude}/${c.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Map ↗
                    </a>
                  )}
                </p>
                <dl className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-lg bg-slate-50 p-2">
                    <dt className="text-[11px] text-slate-500">Last 7 days</dt>
                    <dd className="tabular text-lg font-semibold">
                      <Link href={`/dashboard/violations?camera=${c.id}`} className="hover:text-brand-700">
                        {violations7d}
                      </Link>
                    </dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2">
                    <dt className="text-[11px] text-slate-500">All time</dt>
                    <dd className="tabular text-lg font-semibold">{total}</dd>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2">
                    <dt className="text-[11px] text-slate-500">FPS</dt>
                    <dd className="tabular text-lg font-semibold">{hb?.fps ?? "-"}</dd>
                  </div>
                </dl>
                <dl className="space-y-1 text-xs text-slate-500">
                  <div className="flex justify-between">
                    <dt>Zone</dt>
                    <dd className="text-slate-700">{authorityName?.replace("Lucknow Traffic Police - ", "") ?? "Unassigned"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Speed limit</dt>
                    <dd className="text-slate-700">{c.speedLimitKmph ? `${c.speedLimitKmph} km/h` : "-"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>Last heartbeat</dt>
                    <dd className="text-slate-700">{c.lastSeenAt ? timeAgo(c.lastSeenAt) : "never"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>API key</dt>
                    <dd className="font-mono text-slate-700">{c.apiKeyPrefix}••••</dd>
                  </div>
                  {hb?.version && (
                    <div className="flex justify-between">
                      <dt>Detector version</dt>
                      <dd className="font-mono text-slate-700">{hb.version}</dd>
                    </div>
                  )}
                </dl>
                {demo && c.status !== "DISABLED" && <SimulateButton cameraId={c.id} />}
              </CardBody>
              {isAdmin && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3">
                  <form action={setCameraStatusAction} className="flex items-center gap-1.5">
                    <input type="hidden" name="cameraId" value={c.id} />
                    <Select name="status" defaultValue={c.status} className="h-8 w-auto text-xs" aria-label={`Status of ${c.code}`}>
                      <option value="ACTIVE">Active</option>
                      <option value="MAINTENANCE">Maintenance</option>
                      <option value="DISABLED">Disabled</option>
                    </Select>
                    <button type="submit" className="h-8 rounded-lg px-2 text-xs font-medium text-brand-600 hover:bg-brand-50">
                      Save
                    </button>
                  </form>
                  <RotateKeyButton cameraId={c.id} />
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
