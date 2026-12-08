import { LIFECYCLE, STATUS_LABEL, type Status } from "@/lib/contract";

export function Rail({ status }: { status: Status }) {
  const at = LIFECYCLE.indexOf(status as (typeof LIFECYCLE)[number]);
  return (
    <div>
      <ol aria-label="Service progress" className="grid grid-cols-5 gap-1">
        {LIFECYCLE.map((s, i) => (
          <li key={s} aria-current={i === at ? "step" : undefined}>
            <div className={`h-1.5 ${i <= at ? "bg-ink" : "bg-rule"}`} />
            <span className={`mt-1.5 text-xs leading-tight max-sm:sr-only sm:block ${i === at ? "font-bold" : "text-ink-2"}`}>{STATUS_LABEL[s]}</span>
          </li>
        ))}
      </ol>
      {/* Five labels do not fit side by side on a phone, so only the current one is shown. */}
      {at >= 0 && (
        <p aria-hidden className="mt-1.5 text-sm sm:hidden">
          <span className="font-bold">{STATUS_LABEL[LIFECYCLE[at]]}</span>
          <span className="text-ink-2"> · step {at + 1} of {LIFECYCLE.length}</span>
        </p>
      )}
    </div>
  );
}
