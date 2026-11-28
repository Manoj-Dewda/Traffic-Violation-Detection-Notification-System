import {
  ArrowRight,
  BellRing,
  Bot,
  Camera,
  ClipboardCheck,
  Cpu,
  FileText,
  KeyRound,
  ScanLine,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import Link from "next/link";
import { Evidence } from "@/components/evidence";
import { PublicHeader } from "@/components/public-header";
import { getPublicStats } from "@/lib/queries/public";
import { formatCompactINR } from "@/lib/utils";

export const revalidate = 300;

const PIPELINE = [
  { icon: Camera, title: "Capture", body: "CCTV/RTSP feed processed on an edge box next to the camera. No video leaves the junction." },
  { icon: ScanLine, title: "Detect & track", body: "YOLOv8 + ByteTrack follow every vehicle; rule engines flag wrong-side, red-light and helmet violations." },
  { icon: Cpu, title: "Read plate", body: "EasyOCR with Indian-plate normalisation votes across frames for the most reliable reading." },
  { icon: Workflow, title: "Ingest", body: "Evidence is posted to the cloud API with a per-camera key, retried with backoff and spooled offline." },
  { icon: ClipboardCheck, title: "Review", body: "High-confidence hits on registered vehicles auto-confirm; everything else goes to an officer queue." },
  { icon: BellRing, title: "Notify & collect", body: "e-Challan issued, owner and zone notified by SMS/email, paid online via the citizen portal." },
];

const FEATURES = [
  { icon: Bot, title: "Human-in-the-loop AI", body: "A confidence threshold decides what is automated. Misread plates never generate a fine on their own." },
  { icon: KeyRound, title: "Secure device fleet", body: "Hashed, rotatable API keys per camera, heartbeats for health monitoring, rate-limited ingest." },
  { icon: FileText, title: "Fair, explainable fines", body: "Fines follow the Motor Vehicles Act schedule with repeat-offender multipliers and full evidence." },
  { icon: ShieldCheck, title: "Privacy by design", body: "Citizens verify ownership with their phone number; public challan links are HMAC-signed." },
];

export default async function HomePage() {
  const stats = await getPublicStats().catch(() => null);

  return (
    <div className="min-h-screen bg-white">
      <section className="relative overflow-hidden bg-ink-950 text-white">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(59,108,246,0.35),transparent_50%),radial-gradient(ellipse_at_bottom_right,rgba(245,165,36,0.15),transparent_45%)]" />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.04)_1px,transparent_1px)] bg-[size:48px_48px]" />
        <PublicHeader dark />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pt-12 pb-20 sm:px-6 lg:grid-cols-2 lg:pt-20 lg:pb-28">
          <div className="animate-fade-in">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-slate-300">
              <span className="size-1.5 rounded-full bg-signal-green" /> Edge AI · Cloud review · e-Challan
            </span>
            <h1 className="mt-6 text-4xl leading-[1.1] font-semibold tracking-tight sm:text-5xl">
              From CCTV frame to e-challan, <span className="text-signal-amber">automatically.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-slate-300">
              Sentinel detects traffic violations with computer vision at the roadside, routes uncertain cases to officers, and notifies vehicle owners
              with photographic evidence and a one-tap payment link.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/login" className="inline-flex h-11 items-center gap-2 rounded-lg bg-brand-600 px-5 text-sm font-medium text-white shadow-lg shadow-brand-600/30 hover:bg-brand-500">
                Open the officer console <ArrowRight className="size-4" />
              </Link>
              <Link href="/challan" className="inline-flex h-11 items-center gap-2 rounded-lg border border-white/20 px-5 text-sm font-medium text-white hover:bg-white/10">
                Pay a challan
              </Link>
            </div>
            <p className="mt-4 text-xs text-slate-500">Demo login is pre-filled on the sign-in page.</p>
          </div>
          <div className="relative">
            <div className="absolute -inset-4 rounded-3xl bg-brand-500/20 blur-2xl" aria-hidden />
            <div className="relative rotate-1 rounded-2xl border border-white/10 bg-white/5 p-2 shadow-2xl backdrop-blur">
              <Evidence imageUrl={null} type="NO_HELMET" plateNumber="UP32AB4821" cameraCode="CAM-HZG-01" detectedAt={new Date("2026-02-14T03:12:44Z")} confidence={0.94} className="rounded-xl" />
            </div>
            <div className="absolute -bottom-6 -left-4 hidden w-64 -rotate-2 rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl sm:block">
              <p className="text-[11px] font-medium text-slate-500">SMS · just now</p>
              <p className="mt-1 text-xs leading-relaxed">
                e-Challan UP-LKO-2026-000412: UP 32 AB 4821, riding without helmet at Hazratganj. Fine Rs 1,000. View & pay: sentinel.app/c/…
              </p>
            </div>
          </div>
        </div>
      </section>

      {stats && (
        <section className="border-b border-slate-200">
          <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 py-10 sm:px-6 md:grid-cols-4">
            {[
              ["Violations detected", stats.violations.toLocaleString("en-IN")],
              ["e-Challans issued", stats.challans.toLocaleString("en-IN")],
              ["Fines collected", formatCompactINR(stats.collected)],
              ["Cameras active", `${stats.camerasActive} / ${stats.cameras}`],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-sm text-slate-500">{k}</dt>
                <dd className="tabular mt-1 text-3xl font-semibold tracking-tight">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <p className="text-xs font-semibold tracking-widest text-brand-600 uppercase">How it works</p>
        <h2 className="mt-2 max-w-2xl text-3xl font-semibold tracking-tight">An end-to-end pipeline, from the junction to the citizen&apos;s phone</h2>
        <ol className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-3">
          {PIPELINE.map((step, i) => (
            <li key={step.title} className="bg-white p-6">
              <div className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-lg bg-brand-50 text-brand-600">
                  <step.icon className="size-4.5" />
                </span>
                <span className="font-mono text-xs text-slate-400">0{i + 1}</span>
              </div>
              <h3 className="mt-4 font-semibold">{step.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-slate-50">
        <div className="mx-auto grid max-w-6xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-2">
          <div>
            <p className="text-xs font-semibold tracking-widest text-brand-600 uppercase">Architecture</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight">Edge inference, serverless control plane</h2>
            <p className="mt-4 text-slate-600">
              GPU-heavy inference runs where the video is. The cloud only receives compact, signed events, which keeps bandwidth low and lets the web
              platform scale on Vercel&apos;s serverless runtime with a managed Postgres database.
            </p>
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {FEATURES.map((f) => (
                <div key={f.title}>
                  <f.icon className="size-5 text-brand-600" />
                  <h3 className="mt-2 text-sm font-semibold">{f.title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{f.body}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 font-mono text-xs shadow-sm">
            <ArchitectureDiagram />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <p className="text-xs font-semibold tracking-widest text-brand-600 uppercase">Built with</p>
        <div className="mt-6 flex flex-wrap gap-2">
          {["Next.js 16 (App Router)", "React 19", "TypeScript", "Tailwind CSS 4", "PostgreSQL", "Drizzle ORM", "Zod", "JWT sessions (jose)", "Vercel Blob & Cron", "Twilio SMS", "Resend email", "Python 3", "YOLOv8", "ByteTrack", "EasyOCR", "OpenCV", "Vitest", "Pytest", "GitHub Actions", "Docker"].map((t) => (
            <span key={t} className="rounded-full border border-slate-200 bg-white px-3 py-1 text-sm text-slate-700">
              {t}
            </span>
          ))}
        </div>
      </section>

      <footer className="border-t border-slate-200">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-slate-500 sm:px-6">
          <p>Sentinel: Traffic Violation Detection & Notification System</p>
          <div className="flex gap-4">
            <Link href="/challan" className="hover:text-slate-800">Citizen portal</Link>
            <Link href="/login" className="hover:text-slate-800">Officer console</Link>
            <a href="/api/v1/health" className="hover:text-slate-800">API status</a>
          </div>
        </div>
      </footer>
    </div>
  );
}

function Box({ title, items, tone }: { title: string; items: string[]; tone: string }) {
  return (
    <div className={`rounded-xl border p-4 ${tone}`}>
      <p className="font-sans text-sm font-semibold">{title}</p>
      <ul className="mt-2 space-y-1 text-slate-600">
        {items.map((i) => (
          <li key={i}>· {i}</li>
        ))}
      </ul>
    </div>
  );
}

function Arrow({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 py-2 pl-6 text-[11px] text-slate-400">
      <span className="h-6 w-px bg-slate-300" /> {label}
    </div>
  );
}

function ArchitectureDiagram() {
  return (
    <div>
      <Box title="Edge device (Python)" items={["YOLOv8 detection + ByteTrack", "Wrong-side / red-light / helmet rules", "EasyOCR plate voting", "Offline spool + retry"]} tone="border-amber-200 bg-amber-50/50" />
      <Arrow label="HTTPS multipart · Bearer camera key" />
      <Box title="Next.js on Vercel" items={["/api/v1/ingest: validate, dedupe, decide", "Officer console (RSC + Server Actions)", "Citizen portal + payments", "Daily cron: overdue reminders"]} tone="border-brand-100 bg-brand-50/50" />
      <Arrow label="SQL (Drizzle) · object storage · REST" />
      <div className="grid grid-cols-3 gap-2">
        <Box title="Postgres" items={["Neon"]} tone="border-slate-200" />
        <Box title="Blob" items={["Evidence"]} tone="border-slate-200" />
        <Box title="Messaging" items={["Twilio", "Resend"]} tone="border-slate-200" />
      </div>
    </div>
  );
}
