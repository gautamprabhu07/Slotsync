"use client";
import { useState } from "react";
import { TriangleAlert } from "lucide-react";
import { api } from "@/lib/api-client";
import type { AppointmentDetail, AppointmentSummary, DelayRisk } from "@/lib/contract";
import { formatDate, formatTime, istDate, istMinutes, istToUtc } from "@/lib/time";

/** A completion time, with the day only when it differs from the visit's day. */
export const readyText = (at: string, startAt: string) =>
  istDate(at) === istDate(startAt) ? formatTime(at) : `${formatDate(at)}, ${formatTime(at)}`;

/** The time to tell people, while the car is still being worked on or awaited. */
export const readyAt = (a: AppointmentSummary) => a.estimatedCompletionAt ?? a.endAt;

export const isDelayed = (a: AppointmentSummary) =>
  !!a.estimatedCompletionAt && Date.parse(a.estimatedCompletionAt) > Date.parse(a.endAt)
  && !["READY_FOR_PICKUP", "COMPLETED", "CANCELLED"].includes(a.status);

export function DelayedTag() {
  return <span className="inline-flex items-center gap-1 whitespace-nowrap bg-ink px-1.5 py-0.5 text-sm font-semibold text-lime"><TriangleAlert size={14} aria-hidden /> Delayed</span>;
}

export function RiskList({ risks }: { risks: DelayRisk[] }) {
  return (
    <ul className="mt-1 space-y-1 text-sm">
      {risks.map((r) => (
        <li key={r.appointmentId} className="tabular-nums">
          <strong>{r.reference}</strong> starts {formatDate(r.startAt)}, {formatTime(r.startAt)} on the same {r.resources.join(" and ")} ({r.overlapMin} min overlap)
        </li>
      ))}
    </ul>
  );
}

const hhmm = (at: string) => {
  const m = istMinutes(at);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export function EtaForm({ a, busy, run }: {
  a: AppointmentDetail; busy: boolean;
  run: (action: () => Promise<AppointmentDetail>, success: string) => Promise<boolean>;
}) {
  const [date, setDate] = useState(() => istDate(readyAt(a)));
  const [time, setTime] = useState(() => hhmm(readyAt(a)));
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [h, m] = time.split(":").map(Number);
  const next = date && time ? istToUtc(date, h * 60 + m).toISOString() : "";

  return (
    <form className="space-y-3 border-2 border-ink p-3" onSubmit={async (e) => {
      e.preventDefault();
      if (!confirming) return setConfirming(true);
      const ok = await run(() => api.updateEta(a.id, { fromEstimatedCompletionAt: a.estimatedCompletionAt, estimatedCompletionAt: next, reason: reason.trim() }), "Revised completion time sent to the customer.");
      setConfirming(false);
      if (ok) setReason("");
    }}>
      <h3 className="font-display text-xl font-bold uppercase">Revise completion time</h3>
      <p className="text-sm text-ink-2">Planned end {readyText(a.endAt, a.startAt)}. The reserved slot and price do not change.</p>
      <div className="flex flex-wrap gap-3">
        <label className="text-sm font-semibold">Ready date (IST)
          <input className="field mt-1 block !w-auto font-normal" type="date" required value={date} onChange={(e) => { setDate(e.target.value); setConfirming(false); }} />
        </label>
        <label className="text-sm font-semibold">Ready time (IST)
          <input className="field mt-1 block !w-auto font-normal" type="time" required value={time} onChange={(e) => { setTime(e.target.value); setConfirming(false); }} />
        </label>
      </div>
      <label className="block text-sm font-semibold">Reason for the change (the customer can see it)
        <textarea className="field mt-1 py-2 font-normal" rows={2} required maxLength={500} value={reason} onChange={(e) => { setReason(e.target.value); setConfirming(false); }} />
      </label>
      {confirming && next && <p role="status" className="bg-lime/35 px-3 py-2 text-sm font-semibold">Tell {a.customer.name} the car will be ready {readyText(next, a.startAt)}?</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-ink flex-1" disabled={busy || !reason.trim() || !next}>{busy ? "Updating…" : confirming ? "Confirm update" : "Review update"}</button>
        {confirming && <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}>Back</button>}
      </div>
    </form>
  );
}
