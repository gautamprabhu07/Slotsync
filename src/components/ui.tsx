"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { STATUS_LABEL, type Status } from "@/lib/contract";
import { ApiFailure } from "@/lib/api-client";

export const STATUS_COLOR: Record<Status, string> = {
  CONFIRMED: "var(--color-confirmed)",
  CHECKED_IN: "var(--color-checkedin)",
  IN_PROGRESS: "var(--color-progress)",
  READY_FOR_PICKUP: "var(--color-ready)",
  COMPLETED: "var(--color-completed)",
  CANCELLED: "var(--color-cancelled)",
};

export const errorText = (e: unknown) =>
  e instanceof ApiFailure ? e.error.message : "Could not reach SlotSync. Check your connection and try again.";

/** Load data with loading, error and retry. A `key` change reloads; stale responses are ignored.
 *  `reload` keeps the current data on screen so views do not blank and keyboard focus is not lost. */
export function useLoad<T>(load: () => Promise<T>, key = "") {
  const [state, set] = useState<{ key?: string; data?: T; error?: string }>({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && set({ key, data }),
      (e) => {
        if (e instanceof ApiFailure && e.status === 401) window.location.assign("/login");
        else if (live) set({ key, error: errorText(e) });
      },
    );
    return () => { live = false; };
  }, [key, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const reload = useCallback(() => { set((s) => ({ ...s, error: undefined })); setTick((t) => t + 1); }, []);
  const replace = useCallback((data: T) => set((s) => ({ ...s, data, error: undefined })), []);
  const fresh = state.key === key;
  return { data: fresh ? state.data : undefined, error: fresh ? state.error : undefined, reload, replace };
}

/** Quietly re-fetch while the tab is visible: on return to the tab and, if `everyMs` is set, on a timer.
 *  A failed refresh leaves what is on screen alone and is reported through `failed`. */
export function useRefresh<T>(load: () => Promise<T>, apply: (data: T) => void, enabled: boolean, everyMs = 0) {
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [failed, setFailed] = useState(false);
  const fns = useRef({ load, apply });
  useEffect(() => { fns.current = { load, apply }; });
  const running = useRef(false);
  const check = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      fns.current.apply(await fns.current.load());
      setCheckedAt(new Date());
      setFailed(false);
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 401) window.location.assign("/login");
      else setFailed(true);
    }
    running.current = false;
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const run = () => { if (!document.hidden) void check(); };
    document.addEventListener("visibilitychange", run);
    const timer = everyMs ? window.setInterval(run, everyMs) : undefined;
    return () => { document.removeEventListener("visibilitychange", run); window.clearInterval(timer); };
  }, [enabled, everyMs, check]);
  return { checkedAt, failed, check };
}

export function StatusTag({ status }: { status: Status }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-semibold" style={{ color: STATUS_COLOR[status] }}>
      <span aria-hidden className="size-2 rounded-[1px]" style={{ background: "currentColor" }} />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Plate({ value }: { value: string }) {
  return (
    <span className="inline-block whitespace-nowrap rounded-[3px] border-2 border-ink bg-white px-1.5 font-display text-base font-bold leading-6 tracking-wider text-ink">
      {value}
    </span>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div role="status" className="space-y-2 py-4">
      <span className="sr-only">{label}</span>
      {[0, 1, 2].map((i) => <div key={i} className="h-11 animate-pulse rounded-[3px] bg-rule/60" />)}
    </div>
  );
}

export function ErrorNote({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-l-4 border-cancelled bg-panel px-4 py-3">
      <p className="font-medium">{message}</p>
      {retry && <button className="btn btn-ghost" onClick={retry}>Try again</button>}
    </div>
  );
}
