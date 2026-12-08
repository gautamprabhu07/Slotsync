"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, Plus } from "lucide-react";
import { api, ApiFailure } from "@/lib/api-client";
import type { AppointmentDetail, Slot } from "@/lib/contract";
import { formatDate, formatInr, formatTime, istDate } from "@/lib/time";
import { AddVehicle } from "./add-vehicle";
import { Alternatives } from "./alternatives";
import { Facts } from "./job";
import { SlotPicker } from "./slot-picker";
import { ErrorNote, errorText, Loading, Plate, useLoad } from "./ui";
import { JoinWaitlist } from "./waitlist";

const STEPS = ["Vehicle", "Service", "Time", "Review"];
const TITLES = ["Which car?", "What does it need?", "When suits you?", "Check and confirm"];
const choice = "w-full cursor-pointer border border-rule bg-panel text-left hover:border-ink aria-pressed:border-ink aria-pressed:bg-lime/25 aria-pressed:shadow-[inset_4px_0_0_var(--color-ink)]";

export function BookingFlow({ initialVehicleId }: { initialVehicleId?: string }) {
  const [step, setStep] = useState(0);
  const [vehicleId, setVehicleId] = useState(initialVehicleId ?? "");
  const [serviceId, setServiceId] = useState("");
  const [date, setDate] = useState(() => istDate());
  const [slot, setSlot] = useState<Slot | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lost, setLost] = useState("");
  const [error, setError] = useState("");
  const [booked, setBooked] = useState<AppointmentDetail | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  const base = useLoad(async () => {
    const [vehicles, services] = await Promise.all([api.vehicles(), api.services()]);
    return { vehicles, services };
  });
  const vehicle = base.data?.vehicles.find((v) => v.id === vehicleId);
  const service = base.data?.services.find((s) => s.id === serviceId);
  const availability = useLoad(
    async () => (step === 2 ? api.availability({ vehicleId, serviceId, date }) : null),
    `${step === 2}|${vehicleId}|${serviceId}|${date}`,
  );

  // Move focus to the new step heading, but not on first paint.
  useEffect(() => {
    if (moved.current) heading.current?.focus();
  }, [step, booked]);

  const go = (n: number) => { moved.current = true; setError(""); setLost(""); setStep(n); };

  async function confirm() {
    if (!slot) return;
    moved.current = true;
    setBusy(true);
    setError("");
    try {
      setBooked(await api.book({ vehicleId, serviceId, startAt: slot.startAt }));
    } catch (err) {
      setError(errorText(err));
      if (err instanceof ApiFailure && ["SLOT_UNAVAILABLE", "VEHICLE_CONFLICT", "INVALID_SLOT"].includes(err.error.code)) {
        if (err.error.code !== "INVALID_SLOT") setLost(slot.startAt);
        setSlot(null);
        setStep(2); // availability reloads on re-entry
      }
    }
    setBusy(false);
  }

  if (base.error) return <ErrorNote message={base.error} retry={base.reload} />;
  if (!base.data) return <Loading label="Loading vehicles and services" />;

  if (booked) {
    return (
      <section className="step-in mx-auto max-w-xl border-2 border-ink bg-panel">
        <div className="bg-lime px-6 py-5">
          <p className="flex items-center gap-2 font-semibold"><Check size={20} aria-hidden /> Appointment confirmed</p>
          <h1 ref={heading} tabIndex={-1} className="font-display text-6xl font-bold tracking-wide">{booked.reference}</h1>
        </div>
        <div className="px-6 pt-2">
          <Facts rows={[
            ["Service", booked.service.name],
            ["Vehicle", `${booked.vehicle.manufacturer} ${booked.vehicle.model} · ${booked.vehicle.registrationNumber}`],
            ["Drop off", `${formatDate(booked.startAt)}, ${formatTime(booked.startAt)}`],
            ["Estimated ready", formatTime(booked.endAt)],
            ["Estimated cost", formatInr(booked.priceInr)],
            ["Assigned", `${booked.technician.name}, ${booked.bay.name}`],
          ]} />
        </div>
        <div className="p-6"><Link href={`/appointments/${booked.id}`} className="btn btn-ink w-full">Track this appointment</Link></div>
      </section>
    );
  }

  const ready = [!!vehicle, !!service, !!slot, true][step];
  const ticket: [string, string | undefined, string][] = [
    ["Car", vehicle?.registrationNumber, "hidden lg:block"],
    ["Service", service?.name, "hidden lg:block"],
    ["Starts", slot ? formatTime(slot.startAt) : undefined, ""],
    ["Ready by", slot ? formatTime(slot.endAt) : service && `+${service.durationMin} min`, ""],
    ["Estimate", service && formatInr(service.priceInr), ""],
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_19rem] lg:items-start">
      <div>
        <ol aria-label="Booking steps" className="grid grid-cols-4 gap-1">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button disabled={i >= step} onClick={() => go(i)} aria-current={i === step ? "step" : undefined}
                className={`flex min-h-11 w-full items-center border-t-4 text-sm font-semibold enabled:cursor-pointer enabled:hover:underline ${i <= step ? "border-ink" : "border-rule text-ink-2"}`}>
                {i + 1}. {s}
              </button>
            </li>
          ))}
        </ol>
        <div key={step} className="step-in mt-4 space-y-4">
          <h1 ref={heading} tabIndex={-1} className="font-display text-4xl font-bold uppercase outline-none">{TITLES[step]}</h1>
          {error && <ErrorNote message={error} />}

          {step === 0 && (
            <>
              {!base.data.vehicles.length && <p className="text-ink-2">You have no vehicles yet. Add one to continue.</p>}
              <ul className="space-y-2">
                {base.data.vehicles.map((v) => (
                  <li key={v.id}>
                    <button className={`${choice} flex min-h-16 flex-wrap items-center gap-3 px-4`} aria-pressed={v.id === vehicleId} onClick={() => { setVehicleId(v.id); setSlot(null); }}>
                      <Plate value={v.registrationNumber} />
                      <span className="font-semibold">{v.manufacturer} {v.model}</span>
                      <span className="text-sm capitalize text-ink-2">{v.year} · {v.fuelType.toLowerCase()}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {adding || !base.data.vehicles.length
                ? <AddVehicle onAdded={(v) => { setVehicleId(v.id); setSlot(null); setAdding(false); base.reload(); }} />
                : <button className="btn btn-ghost" onClick={() => setAdding(true)}><Plus size={16} aria-hidden /> Add another vehicle</button>}
            </>
          )}

          {step === 1 && (
            <ul className="space-y-2">
              {base.data.services.map((s) => (
                <li key={s.id}>
                  <button className={`${choice} grid grid-cols-[1fr_auto] gap-x-4 px-4 py-3`} aria-pressed={s.id === serviceId} onClick={() => { setServiceId(s.id); setSlot(null); }}>
                    <span className="font-semibold">{s.name}</span>
                    <span className="text-right font-display text-2xl font-bold leading-none tabular-nums">{formatInr(s.priceInr)}</span>
                    <span className="text-sm text-ink-2">{s.description}</span>
                    <span className="text-right text-sm tabular-nums text-ink-2">{s.durationMin} min</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {step === 2 && (
            <>
              {lost && <Alternatives query={{ vehicleId, serviceId, startAt: lost }} onPick={(s) => { setSlot(s); setDate(istDate(s.startAt)); setLost(""); setError(""); }} />}
              <SlotPicker date={date} availability={availability} selected={slot}
                onDate={(d) => { setDate(d); setSlot(null); setLost(""); }}
                onSelect={(s) => { setSlot(s); setLost(""); setError(""); }}
                onUnavailable={(s) => { setSlot(null); setLost(s.startAt); }} />
              {vehicle && service && availability.data && (
                <JoinWaitlist key={date} vehicle={vehicle} service={service} date={date} noTimes={!availability.data.slots.some((s) => s.available)} />
              )}
            </>
          )}

          {step === 3 && vehicle && service && slot && (
            <Facts rows={[
              ["Vehicle", `${vehicle.manufacturer} ${vehicle.model} · ${vehicle.registrationNumber}`],
              ["Service", `${service.name} · ${service.durationMin} min`],
              ["Date", formatDate(slot.startAt)],
              ["Time", `${formatTime(slot.startAt)} to ${formatTime(slot.endAt)}`],
              ["Estimated price", formatInr(service.priceInr)],
            ]} />
          )}
          {step === 3 && <p className="text-sm text-ink-2">A bay and a technician free for your whole slot are assigned when you confirm, favouring the least booked that day.</p>}
        </div>
      </div>

      <aside aria-label="Job ticket" className="sticky bottom-0 -mx-4 border-t-2 border-ink bg-panel px-4 py-3 sm:mx-0 sm:border-2 lg:top-4 lg:p-4">
        <h2 className="hidden font-display text-xl font-bold uppercase lg:block">Job ticket</h2>
        <dl className="grid grid-cols-3 gap-2 text-sm lg:mt-2 lg:grid-cols-1 lg:divide-y lg:divide-dashed lg:divide-rule">
          {ticket.map(([k, v, c]) => <div key={k} className={`lg:py-2 ${c}`}><dt className="text-ink-2">{k}</dt><dd className="font-semibold tabular-nums">{v ?? "—"}</dd></div>)}
        </dl>
        <button className="btn btn-primary mt-2 w-full lg:mt-3" disabled={!ready || busy} onClick={step === 3 ? confirm : () => go(step + 1)}>
          {step === 3 ? (busy ? "Confirming…" : "Confirm booking") : `Continue to ${STEPS[step + 1].toLowerCase()}`}
        </button>
      </aside>
    </div>
  );
}
