/** Browser-side typed client. UI code calls only this; never fetch API routes directly. */
import type { z } from "zod";
import type * as C from "./contract";

export class ApiFailure extends Error {
  constructor(public status: number, public error: C.ApiError) {
    super(error.message);
  }
}

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    cache: "no-store",
    headers: method === "GET" ? undefined : { "content-type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) {
    throw new ApiFailure(res.status, json?.error ?? { code: "INTERNAL", message: "Something went wrong. Please try again." });
  }
  return json.data as T;
}
const qs = (o: Record<string, string | undefined>) => {
  const p = new URLSearchParams(Object.entries(o).filter((e): e is [string, string] => !!e[1])).toString();
  return p ? `?${p}` : "";
};

export const api = {
  login: (b: z.input<typeof C.loginSchema>) => call<C.User>("/api/auth/login", "POST", b),
  logout: () => call<null>("/api/auth/logout", "POST"),
  me: () => call<C.User>("/api/auth/me"),
  googleStatus: () => call<{ enabled: boolean }>("/api/auth/google/status"),
  services: () => call<C.Service[]>("/api/services"),
  vehicles: () => call<C.Vehicle[]>("/api/vehicles"),
  addVehicle: (b: z.input<typeof C.vehicleSchema>) => call<C.Vehicle>("/api/vehicles", "POST", b),
  availability: (q: z.input<typeof C.availabilityQuery>) => call<C.Availability>(`/api/availability${qs(q)}`),
  alternatives: (q: z.input<typeof C.alternativesQuery>) => call<C.Alternatives>(`/api/availability/alternatives${qs(q)}`),
  reschedule: (id: string, b: z.input<typeof C.rescheduleSchema>) =>
    call<C.AppointmentDetail>(`/api/appointments/${id}/reschedule`, "POST", b),
  heatmap: (q: z.input<typeof C.heatmapQuery> = {}) => call<C.Heatmap>(`/api/manager/heatmap${qs(q)}`),
  appointments: (q: z.input<typeof C.appointmentQuery> = {}) =>
    call<C.AppointmentSummary[]>(`/api/appointments${qs(q)}`),
  book: (b: z.input<typeof C.bookingSchema>) => call<C.AppointmentDetail>("/api/appointments", "POST", b),
  appointment: (id: string) => call<C.AppointmentDetail>(`/api/appointments/${id}`),
  setStatus: (id: string, b: z.input<typeof C.statusSchema>) =>
    call<C.AppointmentDetail>(`/api/appointments/${id}/status`, "POST", b),
  cancel: (id: string, b: z.input<typeof C.cancelSchema> = {}) =>
    call<C.AppointmentDetail>(`/api/appointments/${id}/cancel`, "POST", b),
  addRemark: (id: string, b: z.input<typeof C.remarkSchema>) =>
    call<C.AppointmentDetail>(`/api/appointments/${id}/remarks`, "POST", b),
  updateEta: (id: string, b: z.input<typeof C.etaSchema>) =>
    call<C.AppointmentDetail>(`/api/appointments/${id}/eta`, "POST", b),
  /** Download links, not JSON calls. */
  calendarUrl: (id: string) => `/api/appointments/${id}/calendar`,
  exportUrl: (q: z.input<typeof C.rangeQuery> = {}) => `/api/manager/export${qs(q)}`,
  waitlist: () => call<C.WaitlistEntry[]>("/api/waitlist"),
  joinWaitlist: (b: z.input<typeof C.waitlistSchema>) => call<C.WaitlistEntry>("/api/waitlist", "POST", b),
  withdrawWaitlist: (id: string) => call<C.WaitlistEntry>(`/api/waitlist/${id}/withdraw`, "POST"),
  claimWaitlist: (id: string, b: z.input<typeof C.claimSchema>) =>
    call<C.AppointmentDetail>(`/api/waitlist/${id}/claim`, "POST", b),
  addFeedback: (id: string, b: z.input<typeof C.feedbackSchema>) =>
    call<C.AppointmentDetail>(`/api/appointments/${id}/feedback`, "POST", b),
  resources: (date?: string) => call<C.Resources>(`/api/manager/resources${qs({ date })}`),
  setResource: (kind: "bay" | "technician", id: string, isActive: boolean) =>
    call<null>(`/api/manager/resources/${kind}/${id}`, "PATCH", { isActive }),
  schedule: (date?: string) => call<C.Schedule>(`/api/manager/schedule${qs({ date })}`),
  analytics: (q: z.input<typeof C.rangeQuery> = {}) => call<C.Analytics>(`/api/manager/analytics${qs(q)}`),
};
