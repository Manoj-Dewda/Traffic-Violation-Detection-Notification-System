import Link from "next/link";
import { Logo } from "@/components/logo";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center px-6">
      <div className="text-center">
        <Logo className="justify-center" />
        <p className="mt-10 font-mono text-sm text-brand-600">404</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">This page took a wrong turn</h1>
        <p className="mt-2 text-sm text-slate-500">The page doesn&apos;t exist, or the link has expired.</p>
        <div className="mt-6 flex justify-center gap-3 text-sm font-medium">
          <Link href="/" className="rounded-lg bg-slate-900 px-4 py-2 text-white hover:bg-slate-700">Home</Link>
          <Link href="/challan" className="rounded-lg border border-slate-300 px-4 py-2 hover:bg-slate-50">Look up a challan</Link>
        </div>
      </div>
    </main>
  );
}
