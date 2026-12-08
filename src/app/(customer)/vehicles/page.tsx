"use client";
import Link from "next/link";
import { useState } from "react";
import { AddVehicle } from "@/components/add-vehicle";
import { ErrorNote, Loading, Plate, useLoad } from "@/components/ui";
import { api } from "@/lib/api-client";

export default function Vehicles() {
  const { data, error, reload } = useLoad(() => api.vehicles());
  const [added, setAdded] = useState("");
  const [formKey, setFormKey] = useState(0);

  return (
    <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section>
        <h1 className="font-display text-4xl font-bold uppercase">My vehicles</h1>
        {error ? <ErrorNote message={error} retry={reload} /> : !data ? <Loading label="Loading vehicles" /> : data.length ? (
          <ul className="mt-3 divide-y divide-rule border-y border-rule">
            {data.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 py-3">
                <Plate value={v.registrationNumber} />
                <span className="font-semibold">{v.manufacturer} {v.model}</span>
                <span className="text-sm capitalize text-ink-2">{v.year} · {v.fuelType.toLowerCase()}</span>
                <Link href={`/book?vehicle=${v.id}`} className="ml-auto flex min-h-11 items-center font-semibold underline underline-offset-4">Book this car</Link>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 border-y border-rule py-4 text-ink-2">No vehicles yet. Add your first one below.</p>}
      </section>
      <section className="space-y-3">
        <h2 className="font-display text-2xl font-bold uppercase">Add a vehicle</h2>
        <p role="status" className={added ? "border-l-4 border-ready bg-panel px-4 py-3 font-medium" : "sr-only"}>{added}</p>
        <AddVehicle key={formKey} onAdded={(v) => { setAdded(`${v.manufacturer} ${v.model} (${v.registrationNumber}) added.`); setFormKey((k) => k + 1); reload(); }} />
      </section>
    </div>
  );
}
