"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const AXIS = { fontSize: 11, fill: "#64748b" };
const SERIES = "#257de0";

function ChartTooltip({ active, payload, label, format }: { active?: boolean; payload?: { value: number }[]; label?: string; format: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="text-slate-500">{format(String(label))}</p>
      <p className="tabular mt-0.5 font-semibold text-slate-900">{payload[0].value.toLocaleString("en-IN")} detections</p>
    </div>
  );
}

const dayLabel = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export function TrendChart({ data }: { data: { day: string; total: number }[] }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Daily detections over the last 30 days">
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
          <defs>
            <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIES} stopOpacity={0.22} />
              <stop offset="100%" stopColor={SERIES} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#eef0f3" />
          <XAxis dataKey="day" tickFormatter={dayLabel} tick={AXIS} tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip content={<ChartTooltip format={dayLabel} />} cursor={{ stroke: "#94a3b8", strokeDasharray: "3 3" }} />
          <Area type="monotone" dataKey="total" stroke={SERIES} strokeWidth={2} fill="url(#trendFill)" animationDuration={500} activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const hourLabel = (h: string) => `${String(h).padStart(2, "0")}:00–${String((Number(h) + 1) % 24).padStart(2, "0")}:00`;

export function HourlyChart({ data }: { data: { hour: number; count: number }[] }) {
  return (
    <div className="h-48 w-full" role="img" aria-label="Detections by hour of day">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: -24 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke="#eef0f3" />
          <XAxis dataKey="hour" tick={AXIS} tickLine={false} axisLine={false} interval={3} tickFormatter={(h) => `${h}h`} />
          <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
          <Tooltip content={<ChartTooltip format={hourLabel} />} cursor={{ fill: "#f1f5f9" }} />
          <Bar dataKey="count" fill={SERIES} radius={[4, 4, 0, 0]} animationDuration={500} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
