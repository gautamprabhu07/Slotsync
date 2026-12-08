"use client";
import { useState } from "react";
import { DownloadLink } from "@/components/download";
import { Heatmap } from "@/components/heatmap";
import { ErrorNote, Loading, useLoad } from "@/components/ui";
import { api } from "@/lib/api-client";
import type { Analytics, Utilization } from "@/lib/contract";
import { addDays, formatDate, formatInr, istDate, istToUtc } from "@/lib/time";

const PRESETS = [
  ["Today", 0, 0],
  ["Last 7 days", -6, 0],
  ["Next 7 days", 0, 6],
  ["Last 30 days", -29, 0],
] as const;
const dayLabel = (d: string) => formatDate(istToUtc(d, 720));
const average = (list: Utilization[]) => {
  const active = list.filter((r) => r.isActive);
  return active.length ? Math.round(active.reduce((n, r) => n + r.pct, 0) / active.length) : 0;
};

function Volume({ data }: { data: Analytics["volume"] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  const slot = 100 / data.length;
  const every = Math.ceil(data.length / 10);
  return (
    <section>
      <h2 className="font-display text-2xl font-bold uppercase">Appointment volume</h2>
      <p className="text-sm text-ink-2">Non-cancelled appointments per scheduled day.</p>
      <div className="overflow-x-auto">
        <svg width="100%" height="240" className="mt-3 min-w-[32rem]" role="img" aria-label={`Appointments per day: ${data.map((d) => `${dayLabel(d.date)} ${d.count}`).join(", ")}`}>
          <line x1="0" x2="100%" y1="210" y2="210" stroke="var(--color-ink)" />
          {data.map((d, i) => {
            const h = (d.count / max) * 180;
            return (
              <g key={d.date} className="group">
                <title>{`${dayLabel(d.date)}: ${d.count}`}</title>
                <rect x={`${i * slot}%`} y="0" width={`${slot}%`} height="210" fill="transparent" />
                <rect x={`${i * slot + slot * 0.2}%`} y={210 - h} width={`${slot * 0.6}%`} height={h} className="fill-ink-2 group-hover:fill-ink" />
                {d.count > 0 && <text x={`${i * slot + slot / 2}%`} y={204 - h} textAnchor="middle" className="fill-ink text-xs font-semibold">{d.count}</text>}
                {i % every === 0 && <text x={`${i * slot + slot / 2}%`} y="228" textAnchor="middle" className="fill-ink-2 text-xs">{data.length > 7 ? Number(d.date.slice(8)) : dayLabel(d.date)}</text>}
              </g>
            );
          })}
        </svg>
      </div>
      <details className="text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">Show as table</summary>
        <table className="w-full max-w-sm text-left">
          <thead><tr><th scope="col">Date</th><th scope="col" className="text-right">Appointments</th></tr></thead>
          <tbody className="divide-y divide-rule tabular-nums">{data.map((d) => <tr key={d.date}><td className="py-1">{dayLabel(d.date)}</td><td className="text-right">{d.count}</td></tr>)}</tbody>
        </table>
      </details>
    </section>
  );
}

function UtilizationBars({ title, list }: { title: string; list: Utilization[] }) {
  return (
    <section>
      <h2 className="font-display text-2xl font-bold uppercase">{title}</h2>
      <ul className="mt-1 divide-y divide-rule border-y border-rule">
        {list.map((r) => {
          const [flag, color] = !r.isActive ? ["Unavailable", "text-completed"] : r.pct >= 75 ? ["Overloaded", "text-cancelled"] : r.pct <= 35 ? ["Underused", "text-progress"] : ["Healthy", "text-ready"];
          return (
            <li key={r.id} className="py-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-semibold">{r.name} <span className={`text-sm ${color}`}>· {flag}</span></span>
                <span className="font-display text-2xl font-bold tabular-nums">{r.pct}%</span>
              </div>
              <div aria-hidden className="relative mt-1 h-3 bg-rule/60">
                <div className="h-full rounded-r-[2px] bg-ink" style={{ width: `${Math.min(100, r.pct)}%` }} />
                {[35, 75].map((t) => <span key={t} className="absolute inset-y-[-2px] w-px bg-ink-2" style={{ left: `${t}%` }} />)}
              </div>
              <p className="mt-1 text-xs tabular-nums text-ink-2">{r.reservedMin} of {r.capacityMin} min reserved</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function AnalyticsPage() {
  const [preset, setPreset] = useState(1);
  const today = istDate();
  const range = { from: addDays(today, PRESETS[preset][1]), to: addDays(today, PRESETS[preset][2]) };
  const { data, error, reload } = useLoad(() => api.analytics(range), `${range.from}|${range.to}`);

  const metrics = data && [
    ["Today’s appointments", data.todayTotal, "today"],
    ["Upcoming", data.upcoming, "from now"],
    ["Being serviced", data.inService, `${data.checkedIn} more checked in`],
    ["Completed", data.completed, "in range"],
    ["Cancelled", data.cancelled, "in range"],
    ["Booked value", formatInr(data.estimatedRevenueInr), "estimate, not payments"],
    ["Bay utilization", `${average(data.bayUtilization)}%`, "average, in range"],
    ["Technician utilization", `${average(data.technicianUtilization)}%`, "average, in range"],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-bold uppercase">Analytics</h1>
          <p className="text-sm tabular-nums text-ink-2">{dayLabel(range.from)} to {dayLabel(range.to)}</p>
        </div>
        <div role="group" aria-label="Date range" className="grid w-full grid-cols-2 sm:flex sm:w-auto">
          {PRESETS.map(([label], i) => (
            <button key={label} aria-pressed={preset === i} onClick={() => setPreset(i)} className="min-h-11 cursor-pointer border border-ink bg-panel px-3 text-sm font-semibold aria-pressed:bg-ink aria-pressed:text-panel">{label}</button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
        <DownloadLink key={`${range.from}|${range.to}`} href={api.exportUrl(range)} label="Export CSV" fallbackName={`slotsync-${range.from}-to-${range.to}.csv`} />
        <p className="flex min-h-11 items-center text-sm text-ink-2">Appointments from {dayLabel(range.from)} to {dayLabel(range.to)}.</p>
      </div>
      {error ? <ErrorNote message={error} retry={reload} /> : !data || !metrics ? <Loading label="Loading analytics" /> : (
        <>
          <dl className="grid grid-cols-2 gap-px border border-ink bg-rule md:grid-cols-4">
            {metrics.map(([k, v, note]) => (
              <div key={k} className="bg-panel px-4 py-3">
                <dt className="text-sm font-semibold">{k}</dt>
                <dd><span className="block font-display text-4xl font-bold tabular-nums">{v}</span><span className="text-xs text-ink-2">{note}</span></dd>
              </div>
            ))}
          </dl>
          <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="min-w-0 space-y-8">
              <Volume data={data.volume} />
              <Heatmap />
            </div>
            <div className="space-y-8">
            <UtilizationBars title="Bay utilization" list={data.bayUtilization} />
            <UtilizationBars title="Technician utilization" list={data.technicianUtilization} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
