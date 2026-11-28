import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { features } from "@/lib/env";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  const demo = features.demo;

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-ink-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(59,108,246,0.35),transparent_45%),radial-gradient(circle_at_80%_90%,rgba(245,165,36,0.18),transparent_40%)]" />
        <Link href="/" className="relative">
          <Logo inverted />
        </Link>
        <div className="relative max-w-md">
          <p className="text-xs font-semibold tracking-widest text-brand-100/80 uppercase">Enforcement console</p>
          <h1 className="mt-3 text-3xl leading-tight font-semibold">Review AI-detected violations and issue e-challans in seconds.</h1>
          <ul className="mt-8 space-y-3 text-sm text-slate-300">
            <li>• Human-in-the-loop review queue for low-confidence detections</li>
            <li>• Automatic challans with repeat-offender pricing</li>
            <li>• SMS & email notifications with full delivery audit</li>
          </ul>
        </div>
        <p className="relative text-xs text-slate-500">Access is restricted to authorised traffic personnel. All actions are audited.</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm animate-fade-in">
          <Link href="/" className="lg:hidden">
            <Logo />
          </Link>
          <h2 className="mt-8 text-2xl font-semibold tracking-tight lg:mt-0">Sign in</h2>
          <p className="mt-1 text-sm text-slate-500">Use your department credentials to continue.</p>
          <div className="mt-8">
            <LoginForm next={typeof next === "string" ? next : undefined} demo={demo} />
          </div>
          {demo && (
            <div className="mt-6 rounded-lg border border-dashed border-slate-300 bg-white p-4 text-xs text-slate-600">
              <p className="font-semibold text-slate-800">Demo accounts</p>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono">
                <dt className="text-slate-500">Officer</dt>
                <dd>officer@tvds.dev / Officer@123</dd>
                <dt className="text-slate-500">Admin</dt>
                <dd>admin@tvds.dev / Admin@123</dd>
              </dl>
            </div>
          )}
          <p className="mt-8 text-center text-xs text-slate-500">
            Vehicle owner?{" "}
            <Link href="/challan" className="font-medium text-brand-600 hover:underline">
              Check & pay your challan
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
