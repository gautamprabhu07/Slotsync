"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { api, ApiFailure } from "@/lib/api-client";
import type { AppointmentDetail, Slot } from "@/lib/contract";
import { formatDate, formatTime, istDate } from "@/lib/time";
import { Alternatives } from "./alternatives";
import { SlotPicker } from "./slot-picker";
import { ErrorNote, errorText, Loading, Plate, useLoad } from "./ui";

export function Reschedule({ id }: { id: string }) {
  const appt = useLoad(() => api.appointment(id), id);
  const back = <Link href={`/appointments/${id}`} className="inline-flex min-h-11 items-center gap-1.5 font-semibold"><ArrowLeft size={16} aria-hidden /> Back to appointment</Link>;
  if (appt.error) return <div className="space-y-3">{back}<ErrorNote message={appt.error} retry={appt.reload} /></div>;
  if (!appt.data) return <div className="space-y-3">{back}<Loading label="Loading appointment" /></div>;
  return <div className="space-y-4">{back}<Mover a={appt.data} reloadAppointment={appt.reload} /></div>;
}

function When({ label, startAt, endAt, strong }: { label: string; startAt?: string; endAt?: string; strong?: boolean }) {
  return (
    <div className={`border p-4 ${strong ? "border-ink bg-lime/35" : "border-rule bg-panel"}`}>
      <p className="text-sm font-semibold">{label}</p>
      {startAt && endAt ? (
        <>
          <p className="font-display text-3xl font-bold leading-tight tabular-nums">{formatDate(startAt)}, {formatTime(startAt)}</p>
          <p className="text-sm text-ink-2">Estimated ready {formatTime(endAt)}</p>
        </>
      ) : <p className="font-display text-3xl font-bold leading-tight text-ink-2">Pick a time</p>}
    </div>
  );
}

function Mover({ a, reloadAppointment }: { a: AppointmentDetail; reloadAppointment: () => void }) {
  const today = istDate();
  const original = istDate(a.startAt);
  const [date, setDate] = useState(original < today ? today : original);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [lost, setLost] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [moved, setMoved] = useState<AppointmentDetail>();
  const query = { vehicleId: a.vehicle.id, serviceId: a.service.id, appointmentId: a.id };
  const availability = useLoad(() => api.availability({ ...query, date }), `${a.startAt}|${date}`);

  async function confirm() {
    if (!slot) return;
    setBusy(true);
    setError("");
    try {
      setMoved(await api.reschedule(a.id, { fromStartAt: a.startAt, startAt: slot.startAt }));
    } catch (e) {
      setError(errorText(e));
      if (e instanceof ApiFailure && ["SLOT_UNAVAILABLE", "VEHICLE_CONFLICT"].includes(e.error.code)) setLost(slot.startAt);
      if (e instanceof ApiFailure && ["STALE_STATUS", "RESCHEDULE_NOT_ALLOWED"].includes(e.error.code)) reloadAppointment();
      setSlot(null);
      availability.reload();
    }
    setBusy(false);
  }

  if (moved) {
    return (
      <section className="step-in mx-auto max-w-xl border-2 border-ink bg-panel">
        <div className="bg-lime px-6 py-5">
          <p className="flex items-center gap-2 font-semibold"><Check size={20} aria-hidden /> Appointment moved</p>
          <h1 className="font-display text-5xl font-bold tracking-wide">{moved.reference}</h1>
        </div>
        <div className="space-y-3 p-6">
          <When label="Previous time, now released" startAt={a.startAt} endAt={a.endAt} />
          <When label="New time" startAt={moved.startAt} endAt={moved.endAt} strong />
          <Link href={`/appointments/${moved.id}`} className="btn btn-ink w-full">View appointment</Link>
        </div>
      </section>
    );
  }

  return (
    <>
      <div>
        <h1 className="font-display text-4xl font-bold uppercase">Move your visit</h1>
        <p className="flex flex-wrap items-center gap-2 font-semibold">{a.service.name} · {a.service.durationMin} min <Plate value={a.vehicle.registrationNumber} /> <span className="text-sm font-normal text-ink-2">{a.reference}</span></p>
      </div>
      {!a.canReschedule ? <p className="border-l-4 border-ink bg-panel px-4 py-3">{a.rescheduleBlockedReason ?? "This appointment can no longer be moved."}</p> : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
          <div className="space-y-4">
            {error && <ErrorNote message={`${error} Your booking on ${formatDate(a.startAt)} at ${formatTime(a.startAt)} is unchanged.`} />}
            {lost && <Alternatives query={{ ...query, startAt: lost }} onPick={(s) => { setSlot(s); setDate(istDate(s.startAt)); setLost(""); setError(""); }} />}
            <SlotPicker date={date} availability={availability} selected={slot} currentStartAt={a.startAt}
              onDate={(d) => { setDate(d); setSlot(null); setLost(""); }}
              onSelect={(s) => { setSlot(s); setLost(""); setError(""); }}
              onUnavailable={(s) => { setSlot(null); setLost(s.startAt); }} />
          </div>
          <aside aria-label="Current and proposed times" className="sticky bottom-0 -mx-4 space-y-2 border-t-2 border-ink bg-paper px-4 py-3 sm:mx-0 xl:top-4 xl:border-0 xl:p-0">
            <div className="hidden space-y-2 sm:block">
              <When label="Current booking" startAt={a.startAt} endAt={a.endAt} />
              <When label="Proposed" startAt={slot?.startAt} endAt={slot?.endAt} strong={!!slot} />
            </div>
            <p className="text-sm sm:hidden">{slot ? <>Move to <strong>{formatDate(slot.startAt)}, {formatTime(slot.startAt)}</strong></> : <>Currently <strong>{formatDate(a.startAt)}, {formatTime(a.startAt)}</strong></>}</p>
            <p className="text-sm text-ink-2">Your current time stays reserved until the new one is confirmed.</p>
            <button className="btn btn-primary w-full" disabled={!slot || busy} onClick={confirm}>{busy ? "Moving…" : "Confirm new time"}</button>
          </aside>
        </div>
      )}
    </>
  );
}
