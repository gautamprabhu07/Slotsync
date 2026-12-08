"use client";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ErrorNote, Loading, Plate, StatusTag, useLoad } from "@/components/ui";
import { api } from "@/lib/api-client";
import { LIFECYCLE, STATUS_LABEL, type AppointmentSummary } from "@/lib/contract";
import { formatDate, formatInr, formatTime } from "@/lib/time";

function Rail({ a }: { a: AppointmentSummary }) {
  const at = LIFECYCLE.indexOf(a.status as (typeof LIFECYCLE)[number]);
  return (
    <ol aria-label="Service progress" className="grid grid-cols-5 gap-1">
      {LIFECYCLE.map((s, i) => (
        <li key={s} aria-current={i === at ? "step" : undefined}>
          <div className={`h-1.5 ${i <= at ? "bg-ink" : "bg-rule"}`} />
          <span className={`mt-1.5 block text-[11px] leading-tight sm:text-xs ${i === at ? "font-bold" : "text-ink-2"}`}>{STATUS_LABEL[s]}</span>
        </li>
      ))}
    </ol>
  );
}

function List({ title, items, empty }: { title: string; items: AppointmentSummary[]; empty: string }) {
  return (
    <section>
      <h2 className="font-display text-2xl font-bold uppercase">{title}</h2>
      {items.length ? (
        <ul className="mt-1 divide-y divide-rule border-y border-rule">
          {items.map((a) => (
            <li key={a.id} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[11rem_1fr_auto] sm:items-center">
              <span className="tabular-nums"><span className="font-semibold">{formatDate(a.startAt)}</span> <span className="text-ink-2">{formatTime(a.startAt)}</span></span>
              <span className="flex flex-wrap items-center gap-2">{a.service.name} <Plate value={a.vehicle.registrationNumber} /> <span className="text-sm text-ink-2">{a.reference}</span></span>
              <StatusTag status={a.status} />
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 border-y border-rule py-3 text-ink-2">{empty}</p>}
    </section>
  );
}

export default function Dashboard() {
  const { data, error, reload } = useLoad(async () => {
    const [appointments, vehicles] = await Promise.all([api.appointments(), api.vehicles()]);
    return { appointments, vehicles, loadedAt: Date.now() };
  });

  const byStart = [...(data?.appointments ?? [])].sort((a, b) => a.startAt.localeCompare(b.startAt));
  const active = byStart.filter((a) => ["CHECKED_IN", "IN_PROGRESS", "READY_FOR_PICKUP"].includes(a.status));
  const upcoming = byStart.filter((a) => a.status === "CONFIRMED" && Date.parse(a.endAt) > (data?.loadedAt ?? 0));
  const history = byStart.filter((a) => !active.includes(a) && !upcoming.includes(a)).reverse();
  const next = active[0] ?? upcoming[0];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-bold uppercase sm:text-5xl">My garage</h1>
          <p className="text-ink-2">Book a visit, or check where your car is.</p>
        </div>
        <Link href="/book" className="btn btn-primary w-full sm:w-auto">Book a service <ArrowRight size={18} aria-hidden /></Link>
      </div>
      {error ? <ErrorNote message={error} retry={reload} /> : !data ? <Loading label="Loading your appointments" /> : (
        <>
          <section aria-labelledby="next" className="border-2 border-ink bg-panel">
            <h2 id="next" className="bg-ink px-4 py-2 text-sm font-semibold text-panel sm:px-6">{active[0] ? "In the workshop now" : "Next visit"}</h2>
            {next ? (
              <div className="space-y-5 p-4 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="font-display text-4xl font-bold tabular-nums">{formatDate(next.startAt)}, {formatTime(next.startAt)}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 font-semibold">{next.service.name} <Plate value={next.vehicle.registrationNumber} /></p>
                    <p className="text-sm text-ink-2">{next.vehicle.manufacturer} {next.vehicle.model} · {next.technician.name}, {next.bay.name} · Ref {next.reference}</p>
                  </div>
                  <dl className="flex gap-8 sm:text-right">
                    <div><dt className="text-sm text-ink-2">Estimated ready</dt><dd className="font-display text-3xl font-bold tabular-nums">{formatTime(next.endAt)}</dd></div>
                    <div><dt className="text-sm text-ink-2">Estimate</dt><dd className="font-display text-3xl font-bold tabular-nums">{formatInr(next.priceInr)}</dd></div>
                  </dl>
                </div>
                <Rail a={next} />
              </div>
            ) : <p className="p-4 sm:p-6">Nothing booked. Choose <strong>Book a service</strong> to see open times.</p>}
          </section>
          {active.length > 1 && <List title="Also in the workshop" items={active.slice(1)} empty="" />}
          <List title="Upcoming" items={upcoming.filter((a) => a !== next)} empty="No other upcoming visits." />
          <section>
            <h2 className="font-display text-2xl font-bold uppercase">My vehicles</h2>
            {data.vehicles.length ? (
              <ul className="mt-1 divide-y divide-rule border-y border-rule">
                {data.vehicles.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center gap-3 py-3">
                    <Plate value={v.registrationNumber} />
                    <span className="font-semibold">{v.manufacturer} {v.model}</span>
                    <span className="text-sm capitalize text-ink-2">{v.year} · {v.fuelType.toLowerCase()}</span>
                    <Link href={`/book?vehicle=${v.id}`} className="ml-auto flex min-h-11 items-center font-semibold underline underline-offset-4">Book this car</Link>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-1 border-y border-rule py-3 text-ink-2">No vehicles yet. Add one as the first booking step.</p>}
          </section>
          <List title="Service history" items={history} empty="Past visits will appear here." />
        </>
      )}
    </div>
  );
}
