"use client";
import type { Availability, Slot } from "@/lib/contract";
import { addDays, BOOKING_HORIZON_DAYS, formatDate, formatTime, istDate, istMinutes, istToUtc } from "@/lib/time";
import { ErrorNote, Loading } from "./ui";

const WHY = { PAST: "Time has passed", FULL: "Fully booked", VEHICLE_BUSY: "This car already has a visit then" };
const dayLabel = (d: string) => formatDate(istToUtc(d, 720));

/** Date strip and slot grid shared by booking and rescheduling.
 *  Full or clashing times stay focusable so the customer can ask for alternatives. */
export function SlotPicker({ date, onDate, availability, selected, onSelect, onUnavailable, currentStartAt }: {
  date: string;
  onDate: (d: string) => void;
  availability: { data?: Availability | null; error?: string; reload: () => void };
  selected: Slot | null;
  onSelect: (s: Slot) => void;
  onUnavailable: (s: Slot) => void;
  currentStartAt?: string;
}) {
  const today = istDate();
  const slots = availability.data?.slots ?? [];
  const groups = [
    ["Morning", slots.filter((s) => istMinutes(s.startAt) < 720)],
    ["Afternoon", slots.filter((s) => istMinutes(s.startAt) >= 720)],
  ] as const;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-1 sm:grid-cols-7">
        {Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((d, i) => (
          <button key={d} aria-pressed={d === date} onClick={() => onDate(d)}
            className="min-h-14 cursor-pointer border border-rule bg-panel px-2 text-left text-sm hover:border-ink aria-pressed:border-ink aria-pressed:bg-lime/40">
            <span className="block font-semibold">{i === 0 ? "Today" : dayLabel(d).split(/[, ]+/)[0]}</span>
            <span className="text-ink-2">{dayLabel(d).replace(/^\w+,?\s*/, "")}</span>
          </button>
        ))}
      </div>
      <label className="flex flex-wrap items-center gap-3 text-sm font-semibold">Later date
        <input type="date" className="field !w-auto font-normal" min={today} max={addDays(today, BOOKING_HORIZON_DAYS)} value={date}
          onChange={(e) => e.target.value && onDate(e.target.value)} />
      </label>
      {availability.error ? <ErrorNote message={availability.error} retry={availability.reload} />
        : !availability.data ? <Loading label="Checking open times" />
        : (
          <>
            {!slots.some((s) => s.available) && <p className="border-y border-rule py-3 font-medium">No open times on {dayLabel(date)}. Pick a struck-through time to see alternatives, or try another date.</p>}
            <p className="text-sm text-ink-2">Struck-through times are unavailable; select one to see nearby alternatives. All times are IST.</p>
            {groups.map(([name, list]) => list.length > 0 && (
              <fieldset key={name}>
                <legend className="mb-2 text-sm font-semibold">{name}</legend>
                <div className="grid grid-cols-3 gap-1 sm:grid-cols-4 md:grid-cols-6">
                  {list.map((s) => {
                    const current = s.startAt === currentStartAt;
                    return (
                      <button key={s.startAt} disabled={current || s.reason === "PAST"}
                        aria-pressed={selected?.startAt === s.startAt}
                        aria-label={current ? `${formatTime(s.startAt)}, your current time` : s.available ? formatTime(s.startAt) : `${formatTime(s.startAt)}, unavailable${s.reason ? `: ${WHY[s.reason]}` : ""}. Show alternatives`}
                        title={current ? "Your current time" : s.reason && WHY[s.reason]}
                        onClick={() => (s.available ? onSelect(s) : onUnavailable(s))}
                        className={`min-h-11 cursor-pointer border text-sm font-semibold tabular-nums disabled:cursor-not-allowed aria-pressed:border-ink aria-pressed:bg-lime ${
                          current ? "border-ink bg-ink text-panel" : s.available ? "border-rule bg-panel hover:border-ink" : "border-rule bg-transparent text-ink-2/70 line-through hover:border-ink-2"}`}>
                        {formatTime(s.startAt)}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </>
        )}
    </div>
  );
}
