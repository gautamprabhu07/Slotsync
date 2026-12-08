"use client";
import { useState } from "react";
import { ErrorNote, errorText, Loading, useLoad } from "@/components/ui";
import { api } from "@/lib/api-client";
import type { Resource } from "@/lib/contract";
import { formatTime, istDate } from "@/lib/time";

export default function Resources() {
  const [date, setDate] = useState(() => istDate());
  const { data, error, reload } = useLoad(() => api.resources(date), date);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState({ text: "", failed: false });

  async function toggle(r: Resource) {
    setBusy(r.id);
    setMessage({ text: "", failed: false });
    try {
      await api.setResource(r.kind, r.id, !r.isActive);
      setMessage({ text: `${r.name} is now ${r.isActive ? "unavailable" : "available"}.`, failed: false });
      reload();
    } catch (e) {
      setMessage({ text: `${r.name}: ${errorText(e)}`, failed: true });
    }
    setBusy("");
  }

  const group = (title: string, list: Resource[]) => (
    <section>
      <h2 className="font-display text-2xl font-bold uppercase">{title}</h2>
      <ul className="mt-1 divide-y divide-rule border-y border-ink bg-panel">
        {list.map((r) => (
          <li key={r.id} className="grid gap-3 px-3 py-3 md:grid-cols-[11rem_14rem_1fr_auto] md:items-start">
            <div>
              <p className="font-semibold">{r.name}</p>
              <p className={`text-sm font-semibold ${r.isActive ? "text-ready" : "text-cancelled"}`}>{r.isActive ? "Available" : "Unavailable"}</p>
            </div>
            <div className="text-sm">
              <p className="text-ink-2">Current job</p>
              <p className="font-semibold tabular-nums">{r.current ? `${r.current.vehicle.registrationNumber} until ${formatTime(r.current.endAt)}` : "None"}</p>
              <p className="tabular-nums text-ink-2">{r.utilizationPct}% · {r.reservedMin} min on this day</p>
            </div>
            <div className="text-sm">
              <p className="text-ink-2">Schedule</p>
              {r.schedule.length ? (
                <ul className="tabular-nums">{r.schedule.map((a) => <li key={a.id}>{formatTime(a.startAt)} to {formatTime(a.endAt)} · {a.service.name} · {a.vehicle.registrationNumber}</li>)}</ul>
              ) : <p>Nothing booked</p>}
            </div>
            <div className="md:text-right">
              <button className="btn btn-ghost" disabled={busy === r.id} onClick={() => toggle(r)}>{r.isActive ? "Mark unavailable" : "Mark available"}</button>
              {r.isActive && r.futureReservations > 0 && <p className="mt-1 text-xs tabular-nums text-ink-2">{r.futureReservations} unfinished {r.futureReservations === 1 ? "booking" : "bookings"}</p>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-display text-4xl font-bold uppercase">Resources</h1>
        <label className="text-sm font-semibold">Schedule date
          <input type="date" className="field mt-1 block !w-auto font-normal" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>
      </div>
      <p className="text-sm text-ink-2">A bay or technician with unfinished bookings cannot be marked unavailable.</p>
      <p role={message.failed ? "alert" : "status"} className={message.text ? `border-l-4 bg-panel px-4 py-3 font-medium ${message.failed ? "border-cancelled" : "border-ready"}` : "sr-only"}>{message.text}</p>
      {error ? <ErrorNote message={error} retry={reload} /> : !data ? <Loading label="Loading resources" /> : <>{group("Service bays", data.bays)}{group("Technicians", data.technicians)}</>}
    </div>
  );
}
