"use client";
import Link from "next/link";
import { useState } from "react";
import { api, ApiFailure } from "@/lib/api-client";
import type { Service, Vehicle, WaitlistEntry } from "@/lib/contract";
import { CLOSE_MIN, OPEN_MIN, SLOT_STEP_MIN, formatDate, formatTime, istToUtc } from "@/lib/time";
import { ErrorNote, errorText, Plate, useLoad, useRefresh } from "./ui";

const dayText = (date: string) => formatDate(istToUtc(date, 720));
const minText = (date: string, min: number) => formatTime(istToUtc(date, min));
const NOT_RESERVED = "Joining does not reserve a time or give you priority. A time is yours only once you book it.";

export function JoinWaitlist({ vehicle, service, date, noTimes }: { vehicle: Vehicle; service: Service; date: string; noTimes: boolean }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(OPEN_MIN);
  const [to, setTo] = useState(CLOSE_MIN);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [joined, setJoined] = useState<WaitlistEntry | null>(null);
  const grid = Array.from({ length: (CLOSE_MIN - OPEN_MIN) / SLOT_STEP_MIN + 1 }, (_, i) => OPEN_MIN + i * SLOT_STEP_MIN);

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      setJoined(await api.joinWaitlist({ vehicleId: vehicle.id, serviceId: service.id, date, fromMin: from, toMin: to }));
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  }

  if (joined?.date === date && joined.vehicle.id === vehicle.id && joined.service.id === service.id) {
    return (
      <p role="status" className="border-l-4 border-ready bg-panel px-4 py-3">
        <strong>You are on the waitlist</strong> for {dayText(joined.date)}, {minText(joined.date, joined.fromMin)} to {minText(joined.date, joined.toMin)}. {NOT_RESERVED}{" "}
        <Link href="/dashboard#waitlist" className="font-semibold underline underline-offset-4">View your waitlist</Link>
      </p>
    );
  }

  return (
    <section aria-label="Waitlist" className={`border p-4 ${noTimes ? "border-ink bg-lime/25" : "border-rule bg-panel"}`}>
      <p className="font-semibold">{noTimes ? `No open times on ${dayText(date)}.` : "None of these times work?"}</p>
      {!open ? <button type="button" className="btn btn-ghost mt-2" onClick={() => setOpen(true)}>Join the waitlist for {dayText(date)}</button> : (
        <form onSubmit={join} className="mt-2 space-y-3">
          <p className="flex flex-wrap items-center gap-2 text-sm">{service.name} <Plate value={vehicle.registrationNumber} /> on {dayText(date)}</p>
          <div className="flex flex-wrap gap-3">
            {([["Earliest start", from, setFrom], ["Finish by", to, setTo]] as const).map(([label, value, set]) => (
              <label key={label} className="text-sm font-semibold">{label}
                <select className="field mt-1 block !w-auto font-normal" value={value} onChange={(e) => set(Number(e.target.value))}>
                  {grid.map((m) => <option key={m} value={m}>{minText(date, m)}</option>)}
                </select>
              </label>
            ))}
          </div>
          <p className="text-sm text-ink-2">{NOT_RESERVED}</p>
          {error && <ErrorNote message={error} />}
          <button className="btn btn-ink" disabled={busy || to - from < service.durationMin}>{busy ? "Joining…" : "Join waitlist"}</button>
          {to - from < service.durationMin && <p className="text-sm text-ink-2">The window must be at least {service.durationMin} minutes for this service.</p>}
        </form>
      )}
    </section>
  );
}

/** The customer's waiting entries, with times that are open right now. */
export function Waitlist({ onBooked }: { onBooked: () => void }) {
  const list = useLoad(() => api.waitlist());
  useRefresh(() => api.waitlist(), list.replace, !!list.data, 60_000);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ text: string; id?: string } | null>(null);
  const [leaving, setLeaving] = useState("");

  async function act(key: string, action: () => Promise<{ text: string; id?: string }>) {
    setBusy(key);
    setError("");
    setNotice(null);
    try {
      setNotice(await action());
      onBooked();
    } catch (err) {
      const stale = err instanceof ApiFailure && ["SLOT_UNAVAILABLE", "VEHICLE_CONFLICT", "INVALID_SLOT"].includes(err.error.code);
      setError(errorText(err) + (stale ? " Your waitlist entry is still active; the times below are up to date." : ""));
    }
    list.reload();
    setLeaving("");
    setBusy("");
  }

  const waiting = list.data?.filter((w) => w.status === "WAITING") ?? [];
  if (list.error) return <ErrorNote message={`Your waitlist could not be loaded. ${list.error}`} retry={list.reload} />;
  if (!waiting.length && !notice && !error) return null;

  return (
    <section id="waitlist" aria-labelledby="waitlist-h">
      <h2 id="waitlist-h" className="font-display text-2xl font-bold uppercase">Waitlist</h2>
      <p className="text-sm text-ink-2">Open times are not held for you. A time is yours only once you book it.</p>
      <p role="status" className={notice ? "mt-2 border-l-4 border-ready bg-panel px-4 py-3 font-medium" : "sr-only"}>
        {notice?.text} {notice?.id && <Link href={`/appointments/${notice.id}`} className="underline underline-offset-4">Track it</Link>}
      </p>
      {error && <div className="mt-2"><ErrorNote message={error} /></div>}
      <ul className="mt-2 space-y-3">
        {waiting.map((w) => (
          <li key={w.id} className={`border bg-panel p-4 ${w.opportunities.length ? "border-ink" : "border-rule"}`}>
            <p className="flex flex-wrap items-center gap-2 font-semibold">{w.service.name} <Plate value={w.vehicle.registrationNumber} /></p>
            <p className="text-sm tabular-nums text-ink-2">{dayText(w.date)}, between {minText(w.date, w.fromMin)} and {minText(w.date, w.toMin)}</p>
            {w.opportunities.length ? (
              <div className="mt-2">
                <p className="text-sm font-semibold">Open right now</p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {w.opportunities.map((o) => (
                    <button key={o.startAt} className="btn btn-primary" disabled={!!busy}
                      onClick={() => act(w.id + o.startAt, async () => {
                        const a = await api.claimWaitlist(w.id, { startAt: o.startAt });
                        return { text: `Booked ${a.reference} for ${formatDate(a.startAt)}, ${formatTime(a.startAt)}.`, id: a.id };
                      })}>
                      {busy === w.id + o.startAt ? "Booking…" : `Book ${formatTime(o.startAt)}`}
                    </button>
                  ))}
                </div>
              </div>
            ) : <p className="mt-2 text-sm">Nothing open in this window yet.</p>}
            {leaving === w.id ? (
              <div className="mt-2 flex flex-wrap gap-2">
                <button className="btn btn-ink" disabled={!!busy} onClick={() => act("leave", async () => { await api.withdrawWaitlist(w.id); return { text: "Removed from the waitlist." }; })}>Yes, leave</button>
                <button className="btn btn-ghost" onClick={() => setLeaving("")}>Stay on it</button>
              </div>
            ) : <button className="mt-2 min-h-11 cursor-pointer text-sm font-semibold underline underline-offset-4" onClick={() => setLeaving(w.id)}>Leave waitlist</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
