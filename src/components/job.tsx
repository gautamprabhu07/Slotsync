"use client";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { api, ApiFailure } from "@/lib/api-client";
import { STATUS_LABEL, type AppointmentDetail } from "@/lib/contract";
import { formatDate, formatInr, formatTime } from "@/lib/time";
import { EtaForm, readyText, RiskList } from "./delay";
import { FeedbackView } from "./service-feedback";
import { ErrorNote, errorText, Loading, Plate, StatusTag, useLoad } from "./ui";

export function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="divide-y divide-rule border-y border-rule">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-ink-2">{k}</dt><dd className="text-right font-semibold tabular-nums">{v}</dd></div>
      ))}
    </dl>
  );
}

export const jobRows = (a: AppointmentDetail): [string, string][] => [
  ["Vehicle", `${a.vehicle.manufacturer} ${a.vehicle.model}, ${a.vehicle.year}`],
  ["Service", a.service.name],
  ["Date", formatDate(a.startAt)],
  ["Scheduled", formatTime(a.startAt)],
  ...((a.estimatedCompletionAt
    ? [["Planned end", formatTime(a.endAt)], ["Revised ETA", readyText(a.estimatedCompletionAt, a.startAt)]]
    : [["Estimated completion", formatTime(a.endAt)]]) as [string, string][]),
  ["Estimated cost", formatInr(a.priceInr)],
  ["Technician", a.technician.name],
  ["Bay", a.bay.name],
];

export function Timeline({ a }: { a: AppointmentDetail }) {
  return (
    <ol className="border-l-2 border-ink">
      {a.events.map((e) => (
        <li key={e.id} className="relative pb-4 pl-4 last:pb-0">
          <span aria-hidden className="absolute -left-[5px] top-1.5 size-2 bg-ink" />
          <p className="font-semibold">{e.reschedule ? "Rescheduled" : e.eta ? "Completion time revised" : e.status ? STATUS_LABEL[e.status] : "Service remark"}</p>
          <p className="text-sm tabular-nums text-ink-2">{formatDate(e.at)}, {formatTime(e.at)} · {e.actor.name} ({e.actor.role === "MANAGER" ? "service centre" : "customer"})</p>
          {e.reschedule && <p className="text-sm tabular-nums">Moved from {formatDate(e.reschedule.fromStartAt)}, {formatTime(e.reschedule.fromStartAt)} to {formatDate(e.reschedule.toStartAt)}, {formatTime(e.reschedule.toStartAt)}</p>}
          {e.eta && <p className="text-sm tabular-nums">Ready time changed from {readyText(e.eta.fromAt ?? a.endAt, a.startAt)} to {readyText(e.eta.toAt, a.startAt)}</p>}
          {e.remark && <p className="mt-1 border-l-2 border-rule pl-2">{e.remark}</p>}
        </li>
      ))}
    </ol>
  );
}

/** Run a mutation with busy, error and success feedback. */
export function useAction(onDone: (a: AppointmentDetail) => void, onStale: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function run(action: () => Promise<AppointmentDetail>, success: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      onDone(await action());
      setNotice(success);
      setBusy(false);
      return true;
    } catch (e) {
      setError(errorText(e));
      if (e instanceof ApiFailure && e.status === 409) onStale();
      setBusy(false);
      return false;
    }
  }
  const feedback = (
    <>
      {error && <ErrorNote message={error} />}
      <p role="status" className={notice ? "border-l-4 border-ready bg-panel px-4 py-3 font-medium" : "sr-only"}>{notice}</p>
    </>
  );
  return { busy, run, feedback };
}

function ManagerPanel({ id, onChanged }: { id: string; onChanged: () => void }) {
  const loaded = useLoad(() => api.appointment(id), id);
  const [updated, setUpdated] = useState<AppointmentDetail>();
  const [note, setNote] = useState("");
  const { busy, run, feedback } = useAction(
    (a) => { setUpdated(a); setNote(""); onChanged(); },
    () => { setUpdated(undefined); loaded.reload(); onChanged(); },
  );
  const a = updated ?? loaded.data;
  if (loaded.error) return <div className="p-5"><ErrorNote message={loaded.error} retry={loaded.reload} /></div>;
  if (!a) return <div className="p-5"><Loading label="Loading job" /></div>;
  const remark = note.trim();

  return (
    <div className="space-y-5 p-5">
      <div className="flex items-center justify-between"><Plate value={a.vehicle.registrationNumber} /><StatusTag status={a.status} /></div>
      <Facts rows={[["Reference", a.reference], ["Customer", a.customer.name], ...jobRows(a)]} />
      {!!a.delayRisk?.length && (
        <div role="alert" className="border-l-4 border-progress bg-paper px-3 py-2">
          <p className="font-semibold">Later bookings at risk</p>
          <RiskList risks={a.delayRisk} />
          <p className="mt-1 text-sm text-ink-2">A warning only: nothing has been moved.</p>
        </div>
      )}
      {a.canUpdateEta && <EtaForm key={a.estimatedCompletionAt ?? "planned"} a={a} busy={busy} run={run} />}
      <div className="space-y-3">
        <label className="block text-sm font-semibold">Remark or cancellation reason (the customer can see it)
          <textarea className="field mt-1 py-2 font-normal" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {a.nextStatus && (
          <button className="btn btn-primary w-full" disabled={busy}
            onClick={() => run(() => api.setStatus(a.id, { fromStatus: a.status, toStatus: a.nextStatus!, remark: remark || undefined }), `Marked ${STATUS_LABEL[a.nextStatus!].toLowerCase()}.`)}>
            Mark {STATUS_LABEL[a.nextStatus].toLowerCase()}
          </button>
        )}
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-ghost flex-1" disabled={busy || !remark} onClick={() => run(() => api.addRemark(a.id, { remark }), "Remark added.")}>Add remark</button>
          {a.status === "CONFIRMED" && (
            <button className="btn btn-ghost flex-1 !text-cancelled" disabled={busy || !remark} onClick={() => run(() => api.cancel(a.id, { reason: remark }), "Appointment cancelled.")}>Cancel appointment</button>
          )}
        </div>
        {a.status === "CONFIRMED" && !remark && <p className="text-sm text-ink-2">To cancel, enter a reason first.</p>}
        {feedback}
      </div>
      {a.feedback && <div><h3 className="mb-2 font-display text-xl font-bold uppercase">Customer feedback</h3><FeedbackView feedback={a.feedback} /></div>}
      <div><h3 className="mb-2 font-display text-xl font-bold uppercase">History</h3><Timeline a={a} /></div>
    </div>
  );
}

export function JobDrawer({ job, onClose, onChanged }: { job: { id: string; reference: string; service: { name: string } }; onClose: () => void; onChanged: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="drawer" onClose={onClose} aria-labelledby="job-title" onClick={(e) => e.target === ref.current && ref.current.close()}>
      <div className="on-ink flex items-start justify-between bg-ink p-5 text-panel">
        <div><p className="text-sm text-panel/70">Job {job.reference}</p><h2 id="job-title" className="font-display text-3xl font-bold uppercase">{job.service.name}</h2></div>
        <button className="flex size-11 cursor-pointer items-center justify-center" onClick={() => ref.current?.close()} aria-label="Close details"><X aria-hidden /></button>
      </div>
      <ManagerPanel id={job.id} onChanged={onChanged} />
    </dialog>
  );
}
