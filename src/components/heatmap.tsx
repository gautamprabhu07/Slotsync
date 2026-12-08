"use client";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { addDays, formatDate, istDate, istToUtc } from "@/lib/time";
import { ErrorNote, Loading, useLoad } from "./ui";

const RANGES = [["Last 7 days", -6], ["Next 7 days", 0], ["Previous week", -13]] as const;
// Sequential single hue, light to dark; every cell also prints its value.
const STEPS = [
  { label: "0%", max: 0, bg: "#fffdf8", fg: "#4a524d" },
  { label: "1–25%", max: 25, bg: "#e9f2cf", fg: "#111513" },
  { label: "26–50%", max: 50, bg: "#c9de8c", fg: "#111513" },
  { label: "51–75%", max: 75, bg: "#6b8a26", fg: "#ffffff" },
  { label: "Over 75%", max: Infinity, bg: "#34470c", fg: "#ffffff" },
];
const step = (pct: number) => STEPS.find((s) => pct <= s.max)!;
const hour = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:00`;
const dayLabel = (d: string) => formatDate(istToUtc(d, 720));

export function Heatmap() {
  const [range, setRange] = useState(0);
  const [picked, setPicked] = useState("");
  const from = addDays(istDate(), RANGES[range][1]);
  const to = addDays(from, 6);
  const { data, error, reload } = useLoad(() => api.heatmap({ from, to }), from);

  const cells = (data?.days ?? []).flatMap((d) => d.buckets.map((b) => ({ ...b, date: d.date, key: `${d.date}|${b.startMin}` })));
  const busiest = cells.reduce<(typeof cells)[number] | undefined>((m, c) => (!m || c.pct > m.pct ? c : m), undefined);
  const quietest = cells.reduce<(typeof cells)[number] | undefined>((m, c) => (!m || c.pct < m.pct ? c : m), undefined);
  const empty = cells.every((c) => c.reservedMin === 0);
  const cell = cells.find((c) => c.key === picked) ?? busiest;
  const describe = (c: (typeof cells)[number]) => `${dayLabel(c.date)}, ${hour(c.startMin)} to ${hour(c.startMin + (data?.bucketMin ?? 60))}`;

  return (
    <section aria-labelledby="heat">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="heat" className="font-display text-2xl font-bold uppercase">Reserved bay occupancy</h2>
          <p className="text-sm text-ink-2">Share of bay time reserved, cancelled jobs excluded. {dayLabel(from)} to {dayLabel(to)}.</p>
        </div>
        <div role="group" aria-label="Heatmap week" className="flex flex-wrap">
          {RANGES.map(([label], i) => (
            <button key={label} aria-pressed={range === i} onClick={() => { setRange(i); setPicked(""); }} className="min-h-11 cursor-pointer border border-ink bg-panel px-3 text-sm font-semibold aria-pressed:bg-ink aria-pressed:text-panel">{label}</button>
          ))}
        </div>
      </div>
      {error ? <div className="mt-3"><ErrorNote message={error} retry={reload} /></div> : !data ? <Loading label="Loading occupancy" /> : !cells.length ? <p className="mt-3 border-y border-rule py-4">No occupancy data for this week.</p> : (
        <>
          {empty && <p className="mt-3 border-l-4 border-ink bg-panel px-4 py-2 font-medium">No bay time is reserved in this week.</p>}
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[36rem] border-separate border-spacing-[2px] text-sm tabular-nums">
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 bg-paper text-left font-semibold">Day</th>
                  {data.days[0].buckets.map((b) => <th key={b.startMin} scope="col" className="font-semibold text-ink-2">{hour(b.startMin)}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.days.map((d) => (
                  <tr key={d.date}>
                    <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-paper pr-2 text-left font-semibold">{dayLabel(d.date)}</th>
                    {d.buckets.map((b) => {
                      const key = `${d.date}|${b.startMin}`;
                      const tone = step(b.pct);
                      return (
                        <td key={b.startMin} className="p-0">
                          <button onClick={() => setPicked(key)} onFocus={() => setPicked(key)} onMouseEnter={() => setPicked(key)}
                            aria-pressed={cell?.key === key}
                            aria-label={`${dayLabel(d.date)} ${hour(b.startMin)}: ${Math.round(b.pct)}% occupied, ${b.appointments} appointments`}
                            className="h-11 w-full cursor-pointer border border-rule font-semibold aria-pressed:border-ink aria-pressed:outline aria-pressed:outline-2 aria-pressed:outline-ink"
                            style={{ background: tone.bg, color: tone.fg }}>
                            {Math.round(b.pct)}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul aria-label="Colour legend, percent of bay time reserved" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            {STEPS.map((s) => <li key={s.label} className="flex items-center gap-1.5"><span aria-hidden className="size-3 border border-rule" style={{ background: s.bg }} />{s.label}</li>)}
          </ul>
          {cell && !empty && (
            <p role="status" className="mt-3 border-l-4 border-ink bg-panel px-4 py-2">
              <strong>{describe(cell)}:</strong> {Math.round(cell.pct)}% occupied · {cell.reservedMin} of {cell.capacityMin} bay-minutes · {cell.appointments} {cell.appointments === 1 ? "appointment" : "appointments"}
            </p>
          )}
          {!empty && <div className="mt-2 flex flex-wrap gap-2">
            {busiest && <button className="btn btn-ghost" onClick={() => setPicked(busiest.key)}>Busiest: {describe(busiest)}</button>}
            {quietest && <button className="btn btn-ghost" onClick={() => setPicked(quietest.key)}>Quietest: {describe(quietest)}</button>}
          </div>}
        </>
      )}
    </section>
  );
}
