/** Calendar (.ics) and operations CSV built from stored data only. Server only. */
import type { User } from "./contract";
import { STATUS_LABEL } from "./contract";
import { db } from "./db";
import { HttpError, notFound } from "./http";
import { addDays, istDate, istMinutes, istToUtc } from "./time";

export const EXPORT_MAX_DAYS = 62;
const CRLF = "\r\n";

/** RFC 5545 TEXT escaping. */
export const icsText = (value: string) =>
  value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");

/** Folds to at most 75 octets per line without splitting a character. */
export function icsFold(line: string) {
  const out: string[] = [];
  let current = "";
  for (const ch of line) {
    // Continuation lines start with a space, which counts toward the limit.
    if (Buffer.byteLength(current + ch) > (out.length ? 74 : 75)) {
      out.push(current);
      current = "";
    }
    current += ch;
  }
  out.push(current);
  return out.join(`${CRLF} `);
}

/** UTC form (trailing Z): unambiguous in every calendar, so no VTIMEZONE block is needed. */
const icsTime = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export async function appointmentCalendar(user: User, id: string) {
  const a = await db.appointment.findFirst({
    where: { id, customerId: user.id },
    include: { service: true, vehicle: true, events: { select: { reschedule: true } } },
  });
  if (!a) throw notFound("Appointment");
  if (a.status !== "CONFIRMED") {
    throw new HttpError(409, "EXPORT_NOT_ALLOWED", "Only confirmed appointments can be added to a calendar.");
  }
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SlotSync//Appointments//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${a.id}@slotsync`, // stable across rescheduling, so re-importing updates the same event
    `SEQUENCE:${a.events.filter((e) => e.reschedule).length}`,
    `DTSTAMP:${icsTime(new Date())}`,
    `DTSTART:${icsTime(a.startAt)}`,
    `DTEND:${icsTime(a.endAt)}`,
    `SUMMARY:${icsText(`${a.service.name} (${a.vehicle.registrationNumber})`)}`,
    `DESCRIPTION:${icsText(
      `Booking ${a.reference}\n${a.vehicle.manufacturer} ${a.vehicle.model}, ${a.vehicle.registrationNumber}\nEstimated price: INR ${a.priceInr}\nTimes are India Standard Time at the service centre.`,
    )}`,
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return { filename: `slotsync-${a.reference}.ics`, content: lines.map(icsFold).join(CRLF) + CRLF };
}

/** Quotes every cell and neutralises text a spreadsheet would run as a formula. */
export function csvCell(value: string | number) {
  const text = String(value);
  const safe = typeof value === "string" && /^[\s]*[=+\-@]|^[\t\r\n]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

const clock = (d: Date) => {
  const m = istMinutes(d);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export async function appointmentsCsv(range: { from?: string; to?: string }) {
  const to = range.to ?? istDate();
  const from = range.from ?? addDays(to, -6);
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (days < 1 || days > EXPORT_MAX_DAYS) {
    throw new HttpError(400, "VALIDATION", `Choose a range of 1 to ${EXPORT_MAX_DAYS} days.`, { from: "Invalid range" });
  }
  const rows = await db.appointment.findMany({
    where: { startAt: { gte: istToUtc(from, 0), lt: istToUtc(to, 24 * 60) } },
    include: { customer: { select: { name: true } }, vehicle: true, service: true, bay: true, technician: true },
    orderBy: [{ startAt: "asc" }, { reference: "asc" }],
  });
  const header = [
    "Reference", "Date (IST)", "Start (IST)", "Planned end (IST)", "Estimated completion (IST)", "Status",
    "Service", "Customer", "Registration", "Vehicle", "Bay", "Technician", "Price (INR)",
  ];
  const lines = rows.map((a) => [
    a.reference, istDate(a.startAt), clock(a.startAt), clock(a.endAt),
    a.etaAt ? `${istDate(a.etaAt)} ${clock(a.etaAt)}` : "", STATUS_LABEL[a.status],
    a.service.name, a.customer.name, a.vehicle.registrationNumber, `${a.vehicle.manufacturer} ${a.vehicle.model}`,
    a.bay.name, a.technician.name, a.priceInr,
  ]);
  // BOM so spreadsheet programs read UTF-8.
  const content = "\uFEFF" + [header, ...lines].map((r) => r.map(csvCell).join(",")).join(CRLF) + CRLF;
  return { filename: `slotsync-appointments-${from}-to-${to}.csv`, content };
}

export const download = (file: { filename: string; content: string }, type: string) =>
  new Response(file.content, {
    headers: {
      "content-type": `${type}; charset=utf-8`,
      "content-disposition": `attachment; filename="${file.filename}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
