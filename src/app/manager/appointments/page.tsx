"use client";
import { useState } from "react";
import { Search } from "lucide-react";
import { JobDrawer } from "@/components/job";
import { ErrorNote, Loading, Plate, StatusTag, useLoad } from "@/components/ui";
import { api } from "@/lib/api-client";
import { STATUSES, STATUS_LABEL, type AppointmentSummary, type Status } from "@/lib/contract";
import { formatDate, formatInr, formatTime } from "@/lib/time";

type Filters = { q?: string; date?: string; serviceId?: string; status?: Status };

export default function ManagerAppointments() {
  const [filters, setFilters] = useState<Filters>({});
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<AppointmentSummary | null>(null);
  const services = useLoad(() => api.services());
  const list = useLoad(() => api.appointments(filters), JSON.stringify(filters));
  const set = (f: Filters) => setFilters((s) => ({ ...s, ...f }));

  return (
    <div className="space-y-4">
      <h1 className="font-display text-4xl font-bold uppercase">Appointments</h1>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); set({ q: q.trim() || undefined }); }}>
        <label className="min-w-60 flex-1 text-sm font-semibold">Customer, registration or reference
          <input className="field mt-1 font-normal" type="search" maxLength={60} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button className="btn btn-ink"><Search size={16} aria-hidden /> Search</button>
        <label className="text-sm font-semibold">Date
          <input className="field mt-1 !w-auto block font-normal" type="date" value={filters.date ?? ""} onChange={(e) => set({ date: e.target.value || undefined })} />
        </label>
        <label className="text-sm font-semibold">Service
          <select className="field mt-1 !w-auto block font-normal" value={filters.serviceId ?? ""} onChange={(e) => set({ serviceId: e.target.value || undefined })}>
            <option value="">All services</option>
            {services.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-semibold">Status
          <select className="field mt-1 !w-auto block font-normal" value={filters.status ?? ""} onChange={(e) => set({ status: (e.target.value || undefined) as Status | undefined })}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        <button type="button" className="btn btn-ghost" onClick={() => { setQ(""); setFilters({}); }}>Clear</button>
      </form>

      {list.error ? <ErrorNote message={list.error} retry={list.reload} /> : !list.data ? <Loading label="Loading appointments" />
        : !list.data.length ? <p className="border-y border-rule py-6">No appointments match these filters.</p> : (
          <>
            <p role="status" className="text-sm text-ink-2">{list.data.length} appointments</p>
            <div className="overflow-x-auto border border-ink bg-panel">
              <table className="w-full min-w-[60rem] text-left text-sm">
                <thead className="bg-ink text-panel">
                  <tr>{["When", "Reference", "Customer", "Vehicle", "Service", "Technician · Bay", "Status", "Estimate"].map((h) => <th key={h} scope="col" className="px-3 py-2 font-semibold">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {list.data.map((a) => (
                    <tr key={a.id} className="hover:bg-paper">
                      <td className="whitespace-nowrap px-3 tabular-nums">{formatDate(a.startAt)}, {formatTime(a.startAt)}</td>
                      <td className="px-3"><button className="min-h-11 cursor-pointer whitespace-nowrap font-semibold underline underline-offset-4" onClick={() => setSelected(a)}>{a.reference}</button></td>
                      <td className="px-3">{a.customer.name}</td>
                      <td className="px-3"><Plate value={a.vehicle.registrationNumber} /></td>
                      <td className="px-3">{a.service.name}</td>
                      <td className="px-3">{a.technician.name} · {a.bay.name}</td>
                      <td className="px-3"><StatusTag status={a.status} /></td>
                      <td className="px-3 text-right tabular-nums">{formatInr(a.priceInr)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      {selected && <JobDrawer job={selected} onClose={() => setSelected(null)} onChanged={list.reload} />}
    </div>
  );
}
