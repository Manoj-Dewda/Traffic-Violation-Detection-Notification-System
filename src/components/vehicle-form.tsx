"use client";

import { LoaderCircle, Save } from "lucide-react";
import { useActionState } from "react";
import { createVehicleAction, updateVehicleAction, type VehicleFormState } from "@/app/dashboard/vehicles/actions";
import type { Vehicle } from "@/db/schema";
import { VEHICLE_CLASS_LABELS } from "@/lib/violations/catalog";
import { Button } from "./ui/button";
import { Field, FormMessage, Input, Select, Textarea } from "./ui/form";

export function VehicleForm({ vehicle, defaultPlate }: { vehicle?: Vehicle; defaultPlate?: string }) {
  const [state, action, pending] = useActionState<VehicleFormState, FormData>(vehicle ? updateVehicleAction : createVehicleAction, {});
  const v = (k: keyof Vehicle) => state.values?.[k] ?? (vehicle?.[k] as string | null | undefined) ?? "";
  const err = state.fieldErrors ?? {};

  return (
    <form action={action} className="space-y-5" noValidate>
      {vehicle && <input type="hidden" name="id" value={vehicle.id} />}
      {state.error && <FormMessage tone="error">{state.error}</FormMessage>}
      {state.ok && <FormMessage tone="success">Vehicle details saved.</FormMessage>}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Registration number" htmlFor="plateNumber" error={err.plateNumber} hint="e.g. UP32AB1234 or 22BH1234AA">
          <Input id="plateNumber" name="plateNumber" defaultValue={v("plateNumber") || defaultPlate} className="font-mono uppercase" required aria-invalid={!!err.plateNumber} />
        </Field>
        <Field label="Vehicle class" htmlFor="vehicleClass" error={err.vehicleClass}>
          <Select id="vehicleClass" name="vehicleClass" defaultValue={v("vehicleClass") || "CAR"}>
            {Object.entries(VEHICLE_CLASS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Make" htmlFor="make" error={err.make}>
          <Input id="make" name="make" defaultValue={v("make")} placeholder="Maruti Suzuki" />
        </Field>
        <Field label="Model" htmlFor="model" error={err.model}>
          <Input id="model" name="model" defaultValue={v("model")} placeholder="Swift" />
        </Field>
        <Field label="Colour" htmlFor="color" error={err.color}>
          <Input id="color" name="color" defaultValue={v("color")} placeholder="White" />
        </Field>
      </div>

      <div className="border-t border-slate-100 pt-5">
        <p className="mb-4 text-xs font-semibold tracking-wide text-slate-500 uppercase">Registered owner</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="ownerName" error={err.ownerName}>
            <Input id="ownerName" name="ownerName" defaultValue={v("ownerName")} required aria-invalid={!!err.ownerName} />
          </Field>
          <Field label="Mobile number" htmlFor="ownerPhone" error={err.ownerPhone} hint="Used for SMS challans">
            <Input id="ownerPhone" name="ownerPhone" type="tel" defaultValue={v("ownerPhone")} placeholder="+91 98765 43210" required aria-invalid={!!err.ownerPhone} />
          </Field>
          <Field label="Email (optional)" htmlFor="ownerEmail" error={err.ownerEmail}>
            <Input id="ownerEmail" name="ownerEmail" type="email" defaultValue={v("ownerEmail")} aria-invalid={!!err.ownerEmail} />
          </Field>
          <Field label="Address" htmlFor="address" error={err.address} className="sm:col-span-2">
            <Textarea id="address" name="address" rows={2} defaultValue={v("address")} />
          </Field>
        </div>
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          {pending ? <LoaderCircle className="animate-spin" /> : <Save />} {vehicle ? "Save changes" : "Register vehicle"}
        </Button>
      </div>
    </form>
  );
}
