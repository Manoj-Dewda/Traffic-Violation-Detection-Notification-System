"use client";

import { Check, Copy, KeyRound, LoaderCircle, Plus, RefreshCw, TriangleAlert, X } from "lucide-react";
import { useActionState, useState } from "react";
import { createCameraAction, rotateKeyAction, type CameraKeyState } from "@/app/dashboard/cameras/actions";
import type { Authority } from "@/db/schema";
import { Button } from "./ui/button";
import { Field, FormMessage, Input, Select } from "./ui/form";

function KeyReveal({ apiKey, code }: { apiKey: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4">
      <p className="flex items-center gap-2 text-sm font-medium text-amber-900">
        <TriangleAlert className="size-4" /> Copy the API key for {code} now. It will not be shown again.
      </p>
      <div className="flex gap-2">
        <code className="flex-1 overflow-x-auto rounded-md border border-amber-200 bg-white px-3 py-2 font-mono text-xs whitespace-nowrap text-slate-900">{apiKey}</code>
        <Button
          type="button"
          variant="secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(apiKey);
            setCopied(true);
          }}
        >
          {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <p className="text-xs text-amber-900/80">Start the edge detector with it:</p>
      <pre className="overflow-x-auto rounded-md bg-ink-950 p-3 font-mono text-[11px] leading-relaxed text-slate-200">
        {`export TVDS_API_URL=${typeof window !== "undefined" ? window.location.origin : ""}\nexport TVDS_CAMERA_KEY=${apiKey}\ntvds-edge run --source rtsp://camera.local/stream`}
      </pre>
    </div>
  );
}

export function CreateCameraForm({ authorities }: { authorities: Authority[] }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<CameraKeyState, FormData>(createCameraAction, {});
  const err = state.fieldErrors ?? {};

  if (!open && !state.apiKey) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus /> Add camera
      </Button>
    );
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="new-camera-title">
      <button className="absolute inset-0 bg-slate-950/50" aria-label="Close" onClick={() => setOpen(false)} />
      <div className="relative max-h-[90vh] w-full max-w-lg animate-fade-in overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 id="new-camera-title" className="text-base font-semibold">
            Register edge camera
          </h2>
          <button onClick={() => (state.apiKey ? window.location.reload() : setOpen(false))} className="grid size-8 place-items-center rounded-lg hover:bg-slate-100" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        {state.apiKey ? (
          <div className="space-y-4">
            <KeyReveal apiKey={state.apiKey} code={state.cameraCode!} />
            <Button variant="secondary" className="w-full" onClick={() => window.location.reload()}>
              Done
            </Button>
          </div>
        ) : (
          <form action={action} className="space-y-4">
            {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Camera code" htmlFor="code" error={err.code}>
                <Input id="code" name="code" placeholder="CAM-HZG-03" className="font-mono uppercase" required />
              </Field>
              <Field label="Location" htmlFor="locationName" error={err.locationName}>
                <Input id="locationName" name="locationName" placeholder="Hazratganj" required />
              </Field>
              <Field label="Display name" htmlFor="name" error={err.name} className="sm:col-span-2">
                <Input id="name" name="name" placeholder="Hazratganj Crossing (South)" required />
              </Field>
              <Field label="Latitude" htmlFor="latitude" error={err.latitude}>
                <Input id="latitude" name="latitude" inputMode="decimal" placeholder="26.8505" />
              </Field>
              <Field label="Longitude" htmlFor="longitude" error={err.longitude}>
                <Input id="longitude" name="longitude" inputMode="decimal" placeholder="80.9462" />
              </Field>
              <Field label="Speed limit (km/h)" htmlFor="speedLimitKmph" error={err.speedLimitKmph}>
                <Input id="speedLimitKmph" name="speedLimitKmph" inputMode="numeric" placeholder="40" />
              </Field>
              <Field label="Traffic zone" htmlFor="authorityId" error={err.authorityId}>
                <Select id="authorityId" name="authorityId" defaultValue="">
                  <option value="">Unassigned</option>
                  {authorities.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.zone} · {a.name.replace("Lucknow Traffic Police - ", "")}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? <LoaderCircle className="animate-spin" /> : <KeyRound />} Create camera & generate API key
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

export function RotateKeyButton({ cameraId }: { cameraId: string }) {
  const [state, action, pending] = useActionState<CameraKeyState, FormData>(rotateKeyAction, {});
  const [confirming, setConfirming] = useState(false);

  if (state.apiKey) {
    return (
      <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true">
        <div className="absolute inset-0 bg-slate-950/50" />
        <div className="relative w-full max-w-lg animate-fade-in space-y-4 rounded-xl bg-white p-6 shadow-xl">
          <h2 className="text-base font-semibold">New API key generated</h2>
          <p className="text-sm text-slate-600">The previous key stopped working immediately. Update the device configuration.</p>
          <KeyReveal apiKey={state.apiKey} code={state.cameraCode!} />
          <Button variant="secondary" className="w-full" onClick={() => window.location.reload()}>
            Done
          </Button>
        </div>
      </div>
    );
  }
  return (
    <form action={action} className="inline-flex items-center gap-1">
      <input type="hidden" name="cameraId" value={cameraId} />
      {confirming ? (
        <>
          <Button size="sm" variant="danger" type="submit" disabled={pending}>
            {pending ? <LoaderCircle className="animate-spin" /> : <RefreshCw />} Revoke & rotate
          </Button>
          <Button size="sm" variant="ghost" type="button" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </>
      ) : (
        <Button size="sm" variant="secondary" type="button" onClick={() => setConfirming(true)}>
          <KeyRound /> Rotate key
        </Button>
      )}
      {state.error && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
