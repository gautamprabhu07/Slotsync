"use client";
import { useEffect, useRef } from "react";
import { api } from "@/lib/api-client";
import type { Slot } from "@/lib/contract";
import { formatDate, formatTime } from "@/lib/time";
import { ErrorNote, Loading, useLoad } from "./ui";

export function Alternatives({ query, onPick }: {
  query: { serviceId: string; vehicleId: string; startAt: string; appointmentId?: string };
  onPick: (s: Slot) => void;
}) {
  const { data, error, reload } = useLoad(() => api.alternatives(query), JSON.stringify(query));
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: "nearest" }); }, [data]);

  return (
    <section ref={ref} aria-label="Alternative times" aria-live="polite" className="border-2 border-ink bg-panel">
      <h2 className="bg-ink px-4 py-2 text-sm font-semibold text-panel">
        {formatDate(query.startAt)}, {formatTime(query.startAt)} is not available. Closest options:
      </h2>
      <div className="p-3">
        {error ? <ErrorNote message={error} retry={reload} /> : !data ? <Loading label="Looking for nearby times" />
          : !data.alternatives.length ? <p>No close alternatives right now. Try another date below.</p> : (
            <>
              <ul className="divide-y divide-rule">
                {data.alternatives.map((a) => (
                  <li key={a.startAt} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <div>
                      <p className="font-display text-2xl font-bold leading-tight tabular-nums">{formatDate(a.startAt)}, {formatTime(a.startAt)}</p>
                      <p className="text-sm text-ink-2">{a.durationMin} min · {a.reason}</p>
                    </div>
                    <button className="btn btn-primary" onClick={() => onPick({ startAt: a.startAt, endAt: a.endAt, available: true })}>
                      Choose<span className="sr-only"> {formatDate(a.startAt)} {formatTime(a.startAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-ink-2">Ranked from current bookings. A time is only reserved once you confirm.</p>
            </>
          )}
      </div>
    </section>
  );
}
