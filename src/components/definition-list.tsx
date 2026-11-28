import type { ReactNode } from "react";

export function DefinitionList({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="divide-y divide-slate-100">
      {items.map(([k, v], i) => (
        <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 py-2.5 text-sm">
          <dt className="text-slate-500">{k}</dt>
          <dd className="min-w-0 text-right break-words text-slate-900">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
