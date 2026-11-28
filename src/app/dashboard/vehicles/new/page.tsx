import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { VehicleForm } from "@/components/vehicle-form";
import { requireUser } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Register vehicle" };

export default async function NewVehiclePage({ searchParams }: PageProps<"/dashboard/vehicles/new">) {
  await requireUser();
  const { plate } = await searchParams;
  return (
    <div className="mx-auto max-w-3xl animate-fade-in">
      <Link href="/dashboard/vehicles" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-3.5" /> Vehicle registry
      </Link>
      <div className="mt-3">
        <PageHeader title="Register vehicle" description="Past detections of this plate that had no owner match are linked automatically." />
      </div>
      <Card>
        <CardBody>
          <VehicleForm defaultPlate={typeof plate === "string" ? plate : undefined} />
        </CardBody>
      </Card>
    </div>
  );
}
