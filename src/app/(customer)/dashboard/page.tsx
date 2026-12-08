"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { DelayedTag, isDelayed, readyAt, readyText } from "@/components/delay";
import { Rail } from "@/components/rail";
import { Waitlist } from "@/components/waitlist";
import { ErrorNote, Loading, Plate, StatusTag, useLoad, useRefresh } from "@/components/ui";
import { api } from "@/lib/api-client";
import type { AppointmentSummary } from "@/lib/contract";
import { formatDate, formatInr, formatTime } from "@/lib/time";

function List({ title, items, empty }: { title: string; items: AppointmentSummary[]; empty: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 4);
  return (
    <section>
      <h2 className="font-display text-2xl font-bold uppercase">{title}</h2>
      {items.length ? (
        <ul className="mt-1 divide-y divide-rule border-y border-rule">
          {shown.map((a) => (
            <li key={a.id} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[10.5rem_1fr_auto] sm:items-center">
              <span className="tabular-nums"><span className="font-semibold">{formatDate(a.startAt)}</span> <span className="text-ink-2">{formatTime(a.startAt)}</span></span>
              <span className="flex flex-wrap items-center gap-2">{a.service.name} <Plate value={a.vehicle.registrationNumber} /> <Link href={`/appointments/${a.id}`} className="flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">{a.reference}</Link></span>
              <StatusTag status={a.status} />
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 border-y border-rule py-3 text-ink-2">{empty}</p>}
      {items.length > 4 && (
        <button className="btn btn-ghost mt-2" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}</button>
      )}
    </section>
  );
}

const IN_SHOP = ["READY_FOR_PICKUP", "IN_PROGRESS", "CHECKED_IN"];

/** What the customer should do now, derived only from the appointment's real status. */
function nextStep(a: AppointmentSummary | undefined, now: number) {
  if (!a) return { attention: false, title: "No action needed", body: "Nothing is booked. Reserve a time when your car is due for service." };
  const car = `${a.vehicle.manufacturer} ${a.vehicle.model}`;
  if (a.status === "READY_FOR_PICKUP") return { attention: true, title: "Collect your car", body: `Your ${car} is ready for pickup at the service centre.` };
  if (isDelayed(a)) return { attention: true, title: "Pickup is later", body: `Your ${car} is now expected ${readyText(readyAt(a), a.startAt)}, not ${formatTime(a.endAt)}. Open the visit for the reason.` };
  if (a.status === "IN_PROGRESS") return { attention: false, title: "No action needed", body: `Work on your ${car} is under way. Estimated ready at ${readyText(readyAt(a), a.startAt)}.` };
  if (a.status === "CHECKED_IN") return { attention: false, title: "No action needed", body: `Your ${car} is checked in. Estimated ready at ${readyText(readyAt(a), a.startAt)}.` };
  if (Date.parse(a.startAt) <= now) return { attention: true, title: "Check in at the desk", body: `Your ${formatTime(a.startAt)} slot for the ${car} has started.` };
  return { attention: true, title: "Arrive on time", body: `Bring your ${car} on ${formatDate(a.startAt)} at ${formatTime(a.startAt)}.` };
}

export default function Dashboard() {
  const fetchAll = async () => {
    const [appointments, vehicles] = await Promise.all([api.appointments(), api.vehicles()]);
    return { appointments, vehicles, loadedAt: Date.now() };
  };
  const { data, error, reload, replace } = useLoad(fetchAll);
  useRefresh(fetchAll, replace, !!data); // on return to the tab

  const byStart = [...(data?.appointments ?? [])].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const active = byStart.filter((a) => IN_SHOP.includes(a.status)).sort((a, b) => IN_SHOP.indexOf(a.status) - IN_SHOP.indexOf(b.status));
  const upcoming = byStart.filter((a) => a.status === "CONFIRMED" && Date.parse(a.endAt) > (data?.loadedAt ?? 0));
  const history = byStart.filter((a) => !active.includes(a) && !upcoming.includes(a)).reverse();
  const next = active[0] ?? upcoming[0];
  const step = nextStep(next, data?.loadedAt ?? 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-bold uppercase sm:text-5xl">My garage</h1>
          <p className="text-ink-2">Book a visit, or check where your car is.</p>
        </div>
        <Link href="/book" className="btn btn-primary w-full sm:w-auto">Book a service <ArrowRight size={18} aria-hidden /></Link>
      </div>
      {error ? <ErrorNote message={error} retry={reload} /> : !data ? <Loading label="Loading your appointments" /> : (
        <>
          <dl className="flex divide-x divide-rule border-y border-ink">
            {([["Registered vehicles", data.vehicles.length], ["Upcoming visits", upcoming.length], ["In the workshop", active.length]] as const).map(([k, v]) => (
              <div key={k} className="flex flex-1 flex-col-reverse justify-end px-3 py-2 first:pl-0 sm:flex-row-reverse sm:items-center sm:justify-end sm:gap-3 sm:px-5">
                <dt className="text-xs text-ink-2 sm:text-sm">{k}</dt>
                <dd className="font-display text-3xl font-bold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <section aria-labelledby="next" className="border-2 border-ink bg-panel">
              <h2 id="next" className="flex justify-between gap-3 bg-ink px-4 py-2 text-sm font-semibold text-panel sm:px-6">
                {active[0] ? "In the workshop now" : "Next visit"}{next && <span className="tabular-nums text-panel/70">Ref {next.reference}</span>}
              </h2>
              {next ? (
                <div className="space-y-5 p-4 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="font-display text-4xl font-bold tabular-nums sm:text-5xl">{formatDate(next.startAt)}, {formatTime(next.startAt)}</p>
                      <p className="mt-2 flex flex-wrap items-center gap-2 font-semibold">{next.service.name} <Plate value={next.vehicle.registrationNumber} /> {isDelayed(next) && <DelayedTag />}</p>
                      <p className="text-sm text-ink-2">{next.vehicle.manufacturer} {next.vehicle.model} · {next.technician.name}, {next.bay.name}</p>
                    </div>
                    <dl className="flex gap-8 sm:text-right">
                      <div><dt className="text-sm text-ink-2">{next.estimatedCompletionAt ? "Revised ready" : "Estimated ready"}</dt><dd className="font-display text-3xl font-bold tabular-nums">{readyText(readyAt(next), next.startAt)}</dd>{next.estimatedCompletionAt && <dd className="text-sm tabular-nums text-ink-2">was {formatTime(next.endAt)}</dd>}</div>
                      <div><dt className="text-sm text-ink-2">Estimate</dt><dd className="font-display text-3xl font-bold tabular-nums">{formatInr(next.priceInr)}</dd></div>
                    </dl>
                  </div>
                  <Rail status={next.status} />
                  <Link href={`/appointments/${next.id}`} className="btn btn-ink">Track this visit <ArrowRight size={16} aria-hidden /></Link>
                </div>
              ) : <p className="p-4 sm:p-6">Nothing booked. Choose <strong>Book a service</strong> to see open times.</p>}
            </section>
            <section aria-labelledby="step" className={`order-first xl:order-none flex flex-col justify-center border p-5 sm:p-6 ${step.attention ? "border-ink bg-lime/35" : "border-rule bg-panel"}`}>
              <h2 id="step" className="text-sm font-semibold">{step.attention ? "Needs your attention" : "Your next step"}</h2>
              <p className="mt-2 font-display text-3xl font-bold uppercase leading-tight">{step.title}</p>
              <p className="mt-2">{step.body}</p>
            </section>
          </div>

          <Waitlist onBooked={reload} />

          <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:gap-6">
            <div className="space-y-8">
              {active.length > 1 && <List title="Also in the workshop" items={active.slice(1)} empty="" />}
              <List title="Upcoming" items={upcoming.filter((a) => a !== next)} empty="No other upcoming visits." />
              <List title="Service history" items={history} empty="Past visits will appear here." />
            </div>
            <section className="order-first xl:order-none">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-2xl font-bold uppercase">My vehicles</h2>
                <Link href="/vehicles" className="flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Add or manage</Link>
              </div>
              {data.vehicles.length ? (
                <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                  {data.vehicles.map((v) => (
                    <li key={v.id} className="border border-rule border-t-ink bg-panel p-4">
                      <Plate value={v.registrationNumber} />
                      <p className="mt-2 font-display text-2xl font-bold leading-tight">{v.manufacturer} {v.model}</p>
                      <p className="text-sm capitalize text-ink-2">{v.year} · {v.fuelType.toLowerCase()}</p>
                      <Link href={`/book?vehicle=${v.id}`} className="btn btn-ghost mt-3 w-full">Book service <ArrowRight size={16} aria-hidden /></Link>
                    </li>
                  ))}
                </ul>
              ) : <p className="border-y border-rule py-3 text-ink-2">No vehicles yet. Add one to start booking.</p>}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
