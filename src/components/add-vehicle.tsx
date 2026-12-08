"use client";
import { useState } from "react";
import { api, ApiFailure } from "@/lib/api-client";
import { FUEL_TYPES, vehicleSchema, type Vehicle } from "@/lib/contract";
import { ErrorNote, errorText } from "./ui";

const FIELDS = [
  ["manufacturer", "Manufacturer", "text"],
  ["model", "Model", "text"],
  ["registrationNumber", "Registration number", "text"],
  ["year", "Manufacturing year", "number"],
] as const;

export function AddVehicle({ onAdded }: { onAdded: (v: Vehicle) => void }) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const parsed = vehicleSchema.safeParse(raw);
    setFailure("");
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      onAdded(await api.addVehicle(parsed.data));
    } catch (err) {
      if (err instanceof ApiFailure && err.error.fields) setErrors(err.error.fields);
      setFailure(errorText(err));
    }
    setBusy(false);
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 border border-rule bg-panel p-4 sm:grid-cols-2">
      {FIELDS.map(([name, label, type]) => (
        <label key={name} className="text-sm font-semibold">{label}
          <input name={name} type={type} className="field mt-1 text-base font-normal" aria-invalid={!!errors[name]} aria-describedby={errors[name] ? `${name}-err` : undefined} />
          {errors[name] && <span id={`${name}-err`} className="mt-1 block font-medium text-cancelled">{errors[name]}</span>}
        </label>
      ))}
      <label className="text-sm font-semibold">Fuel type
        <select name="fuelType" className="field mt-1 text-base font-normal">
          {FUEL_TYPES.map((f) => <option key={f} value={f}>{f[0] + f.slice(1).toLowerCase()}</option>)}
        </select>
      </label>
      <div className="self-end"><button className="btn btn-ink w-full" disabled={busy}>{busy ? "Saving…" : "Save vehicle"}</button></div>
      {failure && <div className="sm:col-span-2"><ErrorNote message={failure} /></div>}
    </form>
  );
}
