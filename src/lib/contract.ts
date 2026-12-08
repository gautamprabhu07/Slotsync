/** CONTRACT v1.0: authoritative API types. Owned by the integration session. Client-safe. */
import { z } from "zod";

export const CONTRACT_VERSION = "1.2";
export const ROLES = ["CUSTOMER", "MANAGER"] as const;
export const FUEL_TYPES = ["PETROL", "DIESEL", "ELECTRIC", "HYBRID"] as const;
export const STATUSES = ["CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "READY_FOR_PICKUP", "COMPLETED", "CANCELLED"] as const;
export const LIFECYCLE = ["CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "READY_FOR_PICKUP", "COMPLETED"] as const;
export type Role = (typeof ROLES)[number];
export type FuelType = (typeof FUEL_TYPES)[number];
export type Status = (typeof STATUSES)[number];

/** The only forward transition from each status. Cancellation is a separate endpoint (CONFIRMED only). */
export const NEXT_STATUS: Record<Status, Status | null> = {
  CONFIRMED: "CHECKED_IN",
  CHECKED_IN: "IN_PROGRESS",
  IN_PROGRESS: "READY_FOR_PICKUP",
  READY_FOR_PICKUP: "COMPLETED",
  COMPLETED: null,
  CANCELLED: null,
};
export const STATUS_LABEL: Record<Status, string> = {
  CONFIRMED: "Confirmed",
  CHECKED_IN: "Checked in",
  IN_PROGRESS: "In progress",
  READY_FOR_PICKUP: "Ready for pickup",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

// ---- Request schemas (used by both forms and route handlers) ----
const isRealDate = (s: string) => {
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(s);
};
const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine(isRealDate, "Not a real date");
export const loginSchema = z.object({ email: z.email().max(200), password: z.string().min(1).max(200) });
export const vehicleSchema = z.object({
  manufacturer: z.string().trim().min(2).max(40),
  model: z.string().trim().min(1).max(40),
  registrationNumber: z
    .string()
    .transform((s) => s.toUpperCase().replace(/[\s-]/g, ""))
    .pipe(z.string().regex(/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]{5,12}$/, "Enter a valid registration, e.g. KA01AB1234")),
  year: z.coerce.number().int().min(1980).max(new Date().getFullYear() + 1),
  fuelType: z.enum(FUEL_TYPES),
});
export const bookingSchema = z.strictObject({
  vehicleId: z.string().min(1),
  serviceId: z.string().min(1),
  startAt: z.iso.datetime({ offset: true }),
});
export const availabilityQuery = z.object({
  serviceId: z.string().min(1),
  vehicleId: z.string().min(1),
  date: dateStr,
  appointmentId: z.string().min(1).optional(), // rescheduling: ignore this appointment's own reservation
});
export const alternativesQuery = z.object({
  serviceId: z.string().min(1),
  vehicleId: z.string().min(1),
  startAt: z.iso.datetime({ offset: true }),
  appointmentId: z.string().min(1).optional(),
});
export const rescheduleSchema = z.strictObject({
  fromStartAt: z.iso.datetime({ offset: true }), // the start the customer was looking at
  startAt: z.iso.datetime({ offset: true }),
});
export const etaSchema = z.strictObject({
  fromEstimatedCompletionAt: z.iso.datetime({ offset: true }).nullable(), // the value on screen
  estimatedCompletionAt: z.iso.datetime({ offset: true }),
  reason: z.string().trim().min(1).max(500),
});
export const waitlistSchema = z.strictObject({
  vehicleId: z.string().min(1),
  serviceId: z.string().min(1),
  date: dateStr,
  fromMin: z.number().int().min(540).max(1080).multipleOf(15),
  toMin: z.number().int().min(540).max(1080).multipleOf(15),
});
export const claimSchema = z.strictObject({ startAt: z.iso.datetime({ offset: true }) });
export const feedbackSchema = z.strictObject({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).optional(),
});
export const heatmapQuery = z.object({ from: dateStr.optional(), to: dateStr.optional() });
export const appointmentQuery = z.object({
  q: z.string().trim().max(60).optional(),
  date: dateStr.optional(),
  serviceId: z.string().optional(),
  status: z.enum(STATUSES).optional(),
});
export const statusSchema = z.object({
  fromStatus: z.enum(STATUSES),
  toStatus: z.enum(STATUSES),
  remark: z.string().trim().max(500).optional(),
});
export const cancelSchema = z.object({ reason: z.string().trim().max(500).optional() });
export const remarkSchema = z.object({ remark: z.string().trim().min(1).max(500) });
export const resourcePatchSchema = z.object({ isActive: z.boolean() });
export const rangeQuery = z.object({ from: dateStr.optional(), to: dateStr.optional() });
export const dayQuery = z.object({ date: dateStr.optional() });

// ---- Responses. Envelope: { data: T } | { error: ApiError }. All instants are ISO-8601 UTC. ----
export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "INVALID_SLOT"
  | "SLOT_UNAVAILABLE"
  | "VEHICLE_CONFLICT"
  | "DUPLICATE_REGISTRATION"
  | "INVALID_TRANSITION"
  | "STALE_STATUS"
  | "CANCEL_NOT_ALLOWED"
  | "RESOURCE_IN_USE"
  | "RESCHEDULE_NOT_ALLOWED"
  | "RATE_LIMITED"
  | "ETA_NOT_ALLOWED"
  | "EXPORT_NOT_ALLOWED"
  | "WAITLIST_DUPLICATE"
  | "WAITLIST_LIMIT"
  | "WAITLIST_CLOSED"
  | "FEEDBACK_NOT_ALLOWED"
  | "INTERNAL";
export interface ApiError { code: ErrorCode; message: string; fields?: Record<string, string> }

export interface User { id: string; name: string; email: string; role: Role }
export interface Vehicle {
  id: string; manufacturer: string; model: string; registrationNumber: string; year: number; fuelType: FuelType;
}
export interface Service { id: string; name: string; description: string; durationMin: number; priceInr: number }
export interface Slot { startAt: string; endAt: string; available: boolean; reason?: "PAST" | "FULL" | "VEHICLE_BUSY" }
export interface Availability { date: string; service: Service; slots: Slot[] }
export interface ResourceRef { id: string; name: string }
export interface AppointmentSummary {
  id: string; reference: string; status: Status; startAt: string; endAt: string; priceInr: number;
  estimatedCompletionAt: string | null; // revised ETA; endAt stays the planned reservation
  customer: { id: string; name: string };
  vehicle: Vehicle; service: Service; technician: ResourceRef; bay: ResourceRef;
}
export interface AppointmentEvent {
  id: string; status: Status | null; remark: string | null; at: string; actor: { name: string; role: Role };
  reschedule: { fromStartAt: string; toStartAt: string } | null;
  eta: { fromAt: string | null; toAt: string } | null; // reason is `remark`
}
export interface AppointmentDetail extends AppointmentSummary {
  events: AppointmentEvent[]; // oldest first
  canCancel: boolean; // for the requesting user
  cancelBlockedReason: string | null;
  nextStatus: Status | null; // always null for customers
  canReschedule: boolean; // true only for the owning customer
  rescheduleBlockedReason: string | null;
  canUpdateEta: boolean; // manager, while checked in or in progress
  delayRisk: DelayRisk[] | null; // null for customers
  canGiveFeedback: boolean; // owning customer, completed, none yet
  feedback: { rating: number; comment: string | null; at: string } | null;
}
/** A later booking on the same bay or technician starting before the revised ETA. A warning, not a conflict. */
export interface DelayRisk {
  appointmentId: string; reference: string; startAt: string; resources: ("bay" | "technician")[]; overlapMin: number;
}
export interface WaitlistEntry {
  id: string; vehicle: Vehicle; service: Service; date: string; fromMin: number; toMin: number;
  status: "WAITING" | "WITHDRAWN" | "CONVERTED" | "EXPIRED";
  appointmentId: string | null; createdAt: string;
  opportunities: { startAt: string; endAt: string }[]; // free right now, not reserved
}
export interface Resource extends ResourceRef {
  kind: "bay" | "technician";
  isActive: boolean;
  current: AppointmentSummary | null;
  schedule: AppointmentSummary[]; // selected day, non-cancelled
  futureReservations: number;
  reservedMin: number;
  utilizationPct: number;
}
export interface Resources { date: string; bays: Resource[]; technicians: Resource[] }
export interface Schedule {
  date: string; openMin: number; closeMin: number;
  bays: (ResourceRef & { isActive: boolean })[];
  technicians: (ResourceRef & { isActive: boolean })[];
  appointments: AppointmentSummary[]; // non-cancelled
  delayRisks: { appointmentId: string; reference: string; estimatedCompletionAt: string; affected: DelayRisk[] }[];
}
export interface Utilization extends ResourceRef { isActive: boolean; reservedMin: number; capacityMin: number; pct: number }
export interface Analytics {
  from: string; to: string; today: string;
  todayTotal: number; upcoming: number; inService: number; checkedIn: number;
  completed: number; cancelled: number; estimatedRevenueInr: number;
  volume: { date: string; count: number }[];
  bayUtilization: Utilization[];
  technicianUtilization: Utilization[];
}

export interface Alternative { startAt: string; endAt: string; durationMin: number; reason: string }
export interface Alternatives { requestedStartAt: string; alternatives: Alternative[] } // at most 3, closest first
export interface HeatmapBucket { startMin: number; reservedMin: number; capacityMin: number; pct: number; appointments: number }
export interface Heatmap { from: string; to: string; bucketMin: number; bayCount: number; days: { date: string; buckets: HeatmapBucket[] }[] }
