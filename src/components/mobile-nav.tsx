"use client";

import { Menu, X } from "lucide-react";
import { useState } from "react";
import { Logo } from "./logo";
import { SidebarNav } from "./sidebar-nav";

export function MobileNav({ pendingCount, isAdmin }: { pendingCount: number; isAdmin: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="grid size-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden"
        aria-label="Open navigation"
      >
        <Menu className="size-5" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <button className="absolute inset-0 bg-slate-950/50" aria-label="Close navigation" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 animate-fade-in overflow-y-auto bg-ink-950 p-4">
            <div className="mb-6 flex items-center justify-between">
              <Logo inverted />
              <button onClick={() => setOpen(false)} className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-white/10" aria-label="Close navigation">
                <X className="size-4" />
              </button>
            </div>
            <SidebarNav pendingCount={pendingCount} isAdmin={isAdmin} onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}
    </>
  );
}
