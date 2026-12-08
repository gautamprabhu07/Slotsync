"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { api } from "@/lib/api-client";
import type { AppointmentDetail } from "@/lib/contract";
import { formatDate, formatTime } from "@/lib/time";
import { DelayedTag, isDelayed, readyAt, readyText } from "./delay";
import { DownloadLink } from "./download";
import { Facts, jobRows, Timeline, useAction } from "./job";
import { Rail } from "./rail";
import { FeedbackForm, FeedbackView } from "./service-feedback";
import { ErrorNote, Loading, Plate, StatusTag, useLoad, useRefresh } from "./ui";

export function Tracking({ id }: { id: string }) {
  const loaded = useLoad(() => api.appointment(id), id);
  const [updated, setUpdated] = useState<AppointmentDetail>();
  const [confirming, setConfirming] = useState(false);
  const { busy, run, feedback } = useAction(
    (a) => { setUpdated(a); setConfirming(false); },
    () => { setUpdated(undefined); setConfirming(false); loaded.reload(); },
  );
  const a = updated ?? loaded.data;
  const terminal = a?.status === "COMPLETED" || a?.status === "CANCELLED";
  const live = useRefresh(
    () => api.appointment(id),
    // History is append-only, so a shorter one is an older response that arrived late.
    (next) => setUpdated((prev) => (prev && prev.events.length > next.events.length ? prev : next)),
    !!a && !terminal,
    20_000,
  );
  const back = <Link href="/dashboard" className="inline-flex min-h-11 items-center gap-1.5 font-semibold"><ArrowLeft size={16} aria-hidden /> My garage</Link>;

  const delays = a?.events.filter((e) => e.eta) ?? [];
  const latest = a?.events.filter((e) => e.actor.role === "MANAGER" && e.remark).at(-1);

  if (loaded.error) return <div className="space-y-3">{back}<ErrorNote message={loaded.error} retry={loaded.reload} /></div>;
  if (!a) return <div className="space-y-3">{back}<Loading label="Loading appointment" /></div>;

  return (
    <div className="space-y-6">
      {back}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-ink-2">Booking reference</p>
          <h1 className="font-display text-5xl font-bold tracking-wide">{a.reference}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 font-semibold">{a.service.name} <Plate value={a.vehicle.registrationNumber} /> <StatusTag status={a.status} /> {isDelayed(a) && <DelayedTag />}</p>
        </div>
        <p className="sm:text-right">
          <span className="block text-sm text-ink-2">{formatDate(a.startAt)} · {terminal ? (a.estimatedCompletionAt ? "last ready estimate" : "planned finish") : a.estimatedCompletionAt ? "revised ready time" : "estimated ready"}</span>
          <span className="font-display text-4xl font-bold tabular-nums">{readyText(readyAt(a), a.startAt)}</span>
          {a.estimatedCompletionAt && <span className="block text-sm tabular-nums text-ink-2">Originally planned {formatTime(a.endAt)}</span>}
        </p>
      </div>
      {!terminal && (
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-ink-2">
          <span role="status">{live.failed ? "Could not refresh, so this may be out of date. Trying again shortly." : live.checkedAt ? `Checked at ${formatTime(live.checkedAt)}. Rechecks every 20 seconds while this tab is open.` : "Rechecks every 20 seconds while this tab is open."}</span>
          <button className="min-h-11 cursor-pointer font-semibold text-ink underline underline-offset-4" onClick={live.check}>Check now</button>
        </p>
      )}
      {a.status === "CANCELLED" ? <p className="border-l-4 border-cancelled bg-panel px-4 py-3">This appointment was cancelled. The reason, if given, is in the history below.</p> : <Rail status={a.status} />}
      {isDelayed(a) && (
        <section aria-label="Delay update" className="border-2 border-ink bg-lime/30 px-4 py-3">
          <p className="font-semibold">Your car is now expected {readyText(readyAt(a), a.startAt)}.</p>
          {delays.at(-1)?.remark && <p className="mt-1">Reason from the service centre: {delays.at(-1)!.remark}</p>}
          {latest?.remark && latest.id !== delays.at(-1)?.id && <p className="mt-1">Latest update: {latest.remark}</p>}
          <p className="mt-1 text-sm">Plan your pickup around the new time and wait for the status to show Ready for pickup. Your price is unchanged.</p>
        </section>
      )}
      {(a.canGiveFeedback || a.feedback) && (
        <section aria-labelledby="fb" className="max-w-xl space-y-2">
          <h2 id="fb" className="font-display text-2xl font-bold uppercase">Your feedback</h2>
          {a.feedback ? <FeedbackView feedback={a.feedback} /> : <FeedbackForm id={a.id} onSaved={setUpdated} />}
        </section>
      )}
      <div className="grid gap-8 md:grid-cols-2">
        <section>
          <h2 className="mb-2 font-display text-2xl font-bold uppercase">Details</h2>
          <Facts rows={jobRows(a)} />
          {delays.length > 0 && (
            <div className="mt-6">
              <h2 className="mb-2 font-display text-2xl font-bold uppercase">Delay history</h2>
              <ol className="divide-y divide-rule border-y border-rule">
                {delays.map((e) => (
                  <li key={e.id} className="py-2">
                    <p className="font-semibold tabular-nums">{readyText(e.eta!.fromAt ?? a.endAt, a.startAt)} → {readyText(e.eta!.toAt, a.startAt)}</p>
                    <p className="text-sm tabular-nums text-ink-2">Told {formatDate(e.at)}, {formatTime(e.at)}</p>
                    {e.remark && <p className="text-sm">{e.remark}</p>}
                  </li>
                ))}
              </ol>
            </div>
          )}
          {a.status === "CONFIRMED" && <div className="mt-4"><DownloadLink href={api.calendarUrl(a.id)} label="Add to calendar" fallbackName={`${a.reference}.ics`} /></div>}
        </section>
        <section className="space-y-5">
          <div>
            <h2 className="mb-3 font-display text-2xl font-bold uppercase">Progress and remarks</h2>
            <Timeline a={a} />
          </div>
          <div className="space-y-3 border-t border-rule pt-4">
            <h2 className="font-display text-xl font-bold uppercase">Change the time</h2>
            {a.canReschedule ? <Link href={`/appointments/${a.id}/reschedule`} className="btn btn-ink">Reschedule</Link>
              : <p className="text-ink-2">{a.rescheduleBlockedReason ?? "This appointment can no longer be moved."}</p>}
          </div>
          <div className="space-y-3 border-t border-rule pt-4">
            <h2 className="font-display text-xl font-bold uppercase">Cancellation</h2>
            {!a.canCancel ? <p className="text-ink-2">{a.cancelBlockedReason ?? "This appointment can no longer be cancelled."}</p>
              : !confirming ? (
                <>
                  <p className="text-ink-2">You can cancel until two hours before the start time.</p>
                  <button className="btn btn-ghost !text-cancelled" onClick={() => setConfirming(true)}>Cancel appointment</button>
                </>
              ) : (
                <>
                  <p className="font-semibold">Cancel {a.reference}? The time slot is released to other customers.</p>
                  <div className="flex gap-2">
                    <button className="btn btn-ink" disabled={busy} onClick={() => run(() => api.cancel(a.id), "Appointment cancelled.")}>{busy ? "Cancelling…" : "Yes, cancel it"}</button>
                    <button className="btn btn-ghost" onClick={() => setConfirming(false)}>Keep it</button>
                  </div>
                </>
              )}
            {feedback}
          </div>
        </section>
      </div>
    </div>
  );
}
