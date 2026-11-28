"use client";

import {
  Bell,
  Camera,
  Car,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Settings,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

interface Item {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  badgeKey?: "pending";
  adminOnly?: boolean;
}

const SECTIONS: { title: string; items: Item[] }[] = [
  {
    title: "Operations",
    items: [
      { href: "/dashboard", label: "Overview", icon: LayoutDashboard, exact: true },
      { href: "/dashboard/review", label: "Review queue", icon: ClipboardCheck, badgeKey: "pending" },
      { href: "/dashboard/violations", label: "Violations", icon: TriangleAlert },
      { href: "/dashboard/challans", label: "e-Challans", icon: FileText },
    ],
  },
  {
    title: "Registry",
    items: [
      { href: "/dashboard/vehicles", label: "Vehicles", icon: Car },
      { href: "/dashboard/cameras", label: "Cameras", icon: Camera },
      { href: "/dashboard/notifications", label: "Notifications", icon: Bell },
    ],
  },
  {
    title: "Admin",
    items: [{ href: "/dashboard/settings", label: "Users & audit", icon: Settings, adminOnly: true }],
  },
];

export function SidebarNav({ pendingCount, isAdmin, onNavigate }: { pendingCount: number; isAdmin: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="space-y-6" aria-label="Main">
      {SECTIONS.map((section) => {
        const items = section.items.filter((i) => !i.adminOnly || isAdmin);
        if (!items.length) return null;
        return (
          <div key={section.title}>
            <p className="px-3 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{section.title}</p>
            <ul className="mt-2 space-y-0.5">
              {items.map((item) => {
                const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                        active ? "bg-white/10 text-white" : "text-slate-400 hover:bg-white/5 hover:text-slate-100",
                      )}
                    >
                      <item.icon className={cn("size-4", active ? "text-brand-100" : "text-slate-500 group-hover:text-slate-300")} aria-hidden />
                      <span className="flex-1">{item.label}</span>
                      {item.badgeKey === "pending" && pendingCount > 0 && (
                        <span className="tabular rounded-full bg-signal-amber px-1.5 py-0.5 text-[10px] leading-none font-bold text-ink-950">
                          {pendingCount > 99 ? "99+" : pendingCount}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
