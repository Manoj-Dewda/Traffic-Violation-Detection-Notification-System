import Link from "next/link";
import { Logo } from "./logo";

export function PublicHeader({ dark }: { dark?: boolean }) {
  return (
    <header className={dark ? "relative z-10" : "border-b border-slate-200 bg-white"}>
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/">
          <Logo inverted={dark} />
        </Link>
        <nav className={`flex items-center gap-1 text-sm font-medium ${dark ? "text-slate-300" : "text-slate-600"}`}>
          <Link href="/challan" className={`rounded-lg px-3 py-2 ${dark ? "hover:bg-white/10 hover:text-white" : "hover:bg-slate-100"}`}>
            Pay challan
          </Link>
          <Link
            href="/login"
            className={`rounded-lg px-3 py-2 ${dark ? "bg-white text-ink-950 hover:bg-slate-200" : "bg-slate-900 text-white hover:bg-slate-700"}`}
          >
            Officer login
          </Link>
        </nav>
      </div>
    </header>
  );
}
