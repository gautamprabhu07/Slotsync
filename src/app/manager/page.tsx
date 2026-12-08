"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { readyText, RiskList } from "@/components/delay";
import { JobDrawer } from "@/components/job";
import { ErrorNote, Loading, Plate, STATUS_COLOR, StatusTag, useLoad } from "@/components/ui";
import { api } from "@/lib/api-client";
import { STATUSES, STATUS_LABEL, type AppointmentSummary, type Schedule } from "@/lib/contract";
import { addDays, formatDate, formatTime, istDate, istMinutes, istToUtc } from "@/lib/time";

const dur = (m: number) => [m >= 60 && `${Math.floor(m / 60)}h`, m % 60 && `${m % 60}m`].filter(Boolean).join(" ") || "0m";
const minutesOf = (a: AppointmentSummary) => istMinutes(a.endAt) - istMinutes(a.startAt);

function Lanes({ s, by, onSelect }: { s: Schedule; by: "bays" | "technicians"; onSelect: (a: AppointmentSummary) => void }) {
  return (
    <div aria-label="Day schedule" role="region" className="space-y-3 md:hidden">
      {s[by].map((r) => {
        const jobs = s.appointments.filter((a) => (by === "bays" ? a.bay.id : a.technician.id) === r.id).sort((a, b) => a.startAt.localeCompare(b.startAt));
        const used = jobs.reduce((n, a) => n + minutesOf(a), 0);
        return (
          <section key={r.id} className="border border-ink bg-panel">
            <h2 className="flex justify-between gap-3 bg-ink px-3 py-1.5 text-sm font-semibold text-panel">
              {r.name}<span className="tabular-nums text-panel/70">{r.isActive ? `${Math.round((used / (s.closeMin - s.openMin)) * 100)}% booked` : "Unavailable"}</span>
            </h2>
            {jobs.length ? (
              <ul className="divide-y divide-rule">
                {jobs.map((a) => (
                  <li key={a.id}>
                    <button onClick={() => onSelect(a)} className="flex min-h-14 w-full cursor-pointer flex-wrap items-center justify-between gap-x-3 border-l-[6px] px-3 py-2 text-left" style={{ borderColor: STATUS_COLOR[a.status] }}>
                      <span className="font-semibold tabular-nums">{formatTime(a.startAt)} to {formatTime(a.endAt)}</span>
                      <Plate value={a.vehicle.registrationNumber} />
                      <span className="text-sm">{a.service.name}</span>
                      <StatusTag status={a.status} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="px-3 py-3 text-sm text-ink-2">Nothing booked</p>}
          </section>
        );
      })}
    </div>
  );
}

function Board({ s, by, onSelect }: { s: Schedule; by: "bays" | "technicians"; onSelect: (a: AppointmentSummary) => void }) {
  const span = s.closeMin - s.openMin;
  const pct = (min: number) => `${((min - s.openMin) / span) * 100}%`;
  const width = (min: number) => `${(min / span) * 100}%`;
  const hours = Array.from({ length: span / 60 }, (_, i) => s.openMin + i * 60);
  const now = new Date();
  const nowMin = istDate(now) === s.date ? istMinutes(now) : null;
  const scroller = useRef<HTMLDivElement>(null);
  const focusMin = nowMin ?? Math.min(s.closeMin, ...s.appointments.map((a) => istMinutes(a.startAt)));
  // On narrow screens, open the board at the current time (or first job) instead of 09:00.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const labels = el.querySelector<HTMLElement>("[data-labels]")?.offsetWidth ?? 0;
    el.scrollLeft = ((Math.min(focusMin, s.closeMin) - s.openMin - 60) / span) * (el.scrollWidth - labels);
  }, [s.date]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={scroller} tabIndex={0} role="region" aria-label="Day schedule" className="overflow-x-auto border border-ink bg-panel max-md:hidden">
      <div className="min-w-[56rem]">
        <div className="flex border-b border-ink bg-ink text-panel">
          <div data-labels className="sticky left-0 z-20 w-28 shrink-0 bg-ink px-3 py-1.5 text-sm font-semibold sm:w-40">{by === "bays" ? "Bay" : "Technician"}</div>
          <div className="relative h-12 flex-1">
            {nowMin !== null && nowMin >= s.openMin && nowMin <= s.closeMin && (
              <span className="absolute bottom-0 z-10 -translate-x-1/2 bg-lime px-1 text-xs font-bold leading-4 text-ink" style={{ left: pct(nowMin) }}>Now</span>
            )}
            {hours.map((h) => <span key={h} className="absolute top-1 pl-1.5 font-display text-base font-semibold tabular-nums" style={{ left: pct(h) }}>{String(h / 60).padStart(2, "0")}:00</span>)}
          </div>
        </div>
        {s[by].map((r) => {
          const jobs = s.appointments.filter((a) => (by === "bays" ? a.bay.id : a.technician.id) === r.id).sort((a, b) => a.startAt.localeCompare(b.startAt));
          const used = jobs.reduce((n, a) => n + minutesOf(a), 0);
          const gaps: [number, number][] = [];
          let cursor = s.openMin;
          for (const a of jobs) {
            gaps.push([cursor, istMinutes(a.startAt)]);
            cursor = istMinutes(a.endAt);
          }
          gaps.push([cursor, s.closeMin]);
          return (
            <div key={r.id} className="flex border-b border-rule last:border-b-0">
              <div className="sticky left-0 z-20 w-28 shrink-0 border-r border-ink bg-panel px-3 py-2 sm:w-40">
                <p className="text-sm font-semibold leading-tight">{r.name}</p>
                <p className="text-xs tabular-nums text-ink-2">{r.isActive ? `${Math.round((used / span) * 100)}% booked` : "Unavailable"}</p>
              </div>
              <div className={`relative h-20 flex-1 2xl:h-28 ${r.isActive ? "" : "bg-rule/50"}`}>
                {hours.map((h) => <div key={h} aria-hidden className="absolute inset-y-0 border-l border-rule" style={{ left: pct(h) }} />)}
                {r.isActive && gaps.filter(([a, b]) => b - a >= 45).map(([a, b]) => (
                  <span key={a} className="absolute inset-y-0 flex items-center justify-center text-xs text-ink-2" style={{ left: pct(a), width: width(b - a) }}><span className="bg-panel px-1">{dur(b - a)} free</span></span>
                ))}
                {jobs.map((a) => (
                  <button key={a.id} onClick={() => onSelect(a)}
                    aria-label={`${a.service.name}, ${a.vehicle.registrationNumber}, ${formatTime(a.startAt)} to ${formatTime(a.endAt)}, ${STATUS_LABEL[a.status]}`}
                    title={`${a.service.name} · ${a.vehicle.registrationNumber} · ${STATUS_LABEL[a.status]}`}
                    className="absolute inset-y-1 z-10 cursor-pointer overflow-hidden rounded-[2px] px-1.5 text-left text-white hover:brightness-110"
                    style={{ left: pct(istMinutes(a.startAt)), width: `calc(${width(minutesOf(a))} - 2px)`, background: STATUS_COLOR[a.status] }}>
                    <span className="block truncate font-display text-base font-bold leading-5 tracking-wide">{a.vehicle.registrationNumber}</span>
                    <span className="block truncate text-xs leading-4">{a.service.name}</span>
                    <span className="block truncate text-xs leading-4">{STATUS_LABEL[a.status]}</span>
                  </button>
                ))}
                {nowMin !== null && nowMin >= s.openMin && nowMin <= s.closeMin && (
                  <div aria-hidden className="pointer-events-none absolute inset-y-0 w-[3px] bg-lime outline outline-1 outline-ink" style={{ left: pct(nowMin) }} />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const QUEUES: [string, string[]][] = [
  ["Ready for pickup", ["READY_FOR_PICKUP"]],
  ["On the floor", ["IN_PROGRESS", "CHECKED_IN"]],
  ["Still to arrive", ["CONFIRMED"]],
];

function Queue({ jobs, onSelect }: { jobs: AppointmentSummary[]; onSelect: (a: AppointmentSummary) => void }) {
  return (
    <div className="grid gap-6 xl:grid-cols-3">
      {QUEUES.map(([title, statuses]) => {
        const list = jobs.filter((a) => statuses.includes(a.status)).sort((a, b) => a.startAt.localeCompare(b.startAt));
        return (
          <section key={title}>
            <h2 className="flex justify-between border-b-2 border-ink pb-1 font-display text-xl font-bold uppercase">{title}<span className="tabular-nums">{list.length}</span></h2>
            {list.length ? (
              <ul className="divide-y divide-rule">
                {list.map((a) => (
                  <li key={a.id}>
                    <button onClick={() => onSelect(a)} className="grid min-h-12 w-full cursor-pointer grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-2 text-left text-sm hover:bg-panel">
                      <span className="font-semibold tabular-nums">{formatTime(a.startAt)}</span>
                      <span className="truncate">{a.service.name} · {a.bay.name}</span>
                      <Plate value={a.vehicle.registrationNumber} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="py-3 text-sm text-ink-2">None</p>}
          </section>
        );
      })}
    </div>
  );
}

export default function ManagerSchedule() {
  const [date, setDate] = useState(() => istDate());
  const [by, setBy] = useState<"bays" | "technicians">("bays");
  const [selected, setSelected] = useState<AppointmentSummary | null>(null);
  const { data, error, reload } = useLoad(() => api.schedule(date), date);
  const label = formatDate(istToUtc(date, 720));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-4xl font-bold uppercase leading-none">{date === istDate() ? "Today’s floor" : "Floor plan"}</h1>
          <p className="mt-1 text-sm tabular-nums text-ink-2">
            {label}{data && ` · ${data.appointments.length} jobs · ${dur(data.appointments.reduce((n, a) => n + minutesOf(a), 0))} booked`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Rows" className="flex">
            {(["bays", "technicians"] as const).map((k) => (
              <button key={k} aria-pressed={by === k} onClick={() => setBy(k)} className="min-h-11 cursor-pointer border border-ink bg-panel px-3 text-sm font-semibold capitalize aria-pressed:bg-ink aria-pressed:text-panel">{k}</button>
            ))}
          </div>
          <button className="btn btn-ghost !px-3" aria-label="Previous day" onClick={() => setDate(addDays(date, -1))}><ChevronLeft size={18} aria-hidden /></button>
          <input type="date" aria-label="Schedule date" className="field !w-auto" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button className="btn btn-ghost !px-3" aria-label="Next day" onClick={() => setDate(addDays(date, 1))}><ChevronRight size={18} aria-hidden /></button>
          <button className="btn btn-ghost" onClick={reload}><RefreshCw size={16} aria-hidden /> Refresh</button>
        </div>
      </div>
      {error ? <ErrorNote message={error} retry={reload} /> : !data ? <Loading label="Loading schedule" /> : (
        <>
          {!data.appointments.length && <p className="border-l-4 border-ink bg-panel px-4 py-2">No jobs booked for this date. Every lane is open.</p>}
          {data.delayRisks.map((d) => {
            const job = data.appointments.find((a) => a.id === d.appointmentId);
            return (
              <div key={d.appointmentId} className="border-l-4 border-progress bg-panel px-4 py-2">
                <p className="font-semibold">
                  Delay risk: {d.reference}{job && ` is now due ${readyText(d.estimatedCompletionAt, job.startAt)}`}
                  {job && <button className="ml-3 min-h-11 cursor-pointer underline underline-offset-4" onClick={() => setSelected(job)}>Open job</button>}
                </p>
                <RiskList risks={d.affected} />
              </div>
            );
          })}
          <Lanes s={data} by={by} onSelect={setSelected} />
          <Board s={data} by={by} onSelect={setSelected} />
          <ul aria-label="Status colours" className="flex flex-wrap gap-x-5 gap-y-1">{STATUSES.filter((s) => s !== "CANCELLED").map((s) => <li key={s}><StatusTag status={s} /></li>)}</ul>
          {data.appointments.length > 0 && <Queue jobs={data.appointments} onSelect={setSelected} />}
        </>
      )}
      {selected && <JobDrawer job={selected} onClose={() => setSelected(null)} onChanged={reload} />}
    </div>
  );
}
