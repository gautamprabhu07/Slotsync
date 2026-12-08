import { LIFECYCLE, STATUS_LABEL, type Status } from "@/lib/contract";

export function Rail({ status }: { status: Status }) {
  const at = LIFECYCLE.indexOf(status as (typeof LIFECYCLE)[number]);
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
