/** Bays and technicians: schedules, current job and availability. Server only. */
import { toSummary, onDate, summaryInclude } from "./appointments";
import { withScheduleLock } from "./booking";
import type { Resource, Resources } from "./contract";
import { db } from "./db";
import { HttpError, notFound } from "./http";
import { utilizationPct } from "./metrics";

export type Kind = "bay" | "technician";
const FOREIGN_KEY = { bay: "bayId", technician: "technicianId" } as const;

export async function getResources(date: string): Promise<Resources> {
  const now = new Date();
  const [bays, technicians, day, open] = await Promise.all([
    db.bay.findMany({ orderBy: { id: "asc" } }),
    db.technician.findMany({ orderBy: { id: "asc" } }),
    db.appointment.findMany({
      where: { startAt: onDate(date), status: { not: "CANCELLED" } },
      include: summaryInclude,
      orderBy: { startAt: "asc" },
    }),
    // Anything that can still be "current" or that blocks deactivation.
    db.appointment.findMany({
      where: {
        OR: [{ status: { in: ["CHECKED_IN", "IN_PROGRESS"] } }, { status: { not: "CANCELLED" }, endAt: { gt: now } }],
      },
      include: summaryInclude,
      orderBy: { startAt: "asc" },
    }),
  ]);

  const build = (kind: Kind, r: { id: string; name: string; isActive: boolean }): Resource => {
    const key = FOREIGN_KEY[kind];
    const mine = open.filter((a) => a[key] === r.id);
    // The job being worked on, otherwise the booking whose reserved interval covers this moment.
    const current =
      mine.find((a) => a.status === "IN_PROGRESS") ??
      mine.find((a) => a.status === "CHECKED_IN" && a.startAt <= now) ??
      mine.find((a) => a.status !== "COMPLETED" && a.startAt <= now && a.endAt > now);
    const schedule = day.filter((a) => a[key] === r.id);
    const reservedMin = schedule.reduce((sum, a) => sum + a.durationMin, 0);
    return {
      id: r.id,
      name: r.name,
      kind,
      isActive: r.isActive,
      current: current ? toSummary(current) : null,
      schedule: schedule.map(toSummary),
      futureReservations: mine.filter((a) => a.endAt > now).length,
      reservedMin,
      utilizationPct: utilizationPct(reservedMin, 1),
    };
  };

  return {
    date,
    bays: bays.map((b) => build("bay", b)),
    technicians: technicians.map((t) => build("technician", t)),
  };
}

/** Same lock as booking, so a booking and a deactivation cannot both succeed. */
export async function setResourceAvailability(kind: Kind, id: string, isActive: boolean) {
  await withScheduleLock(async (tx) => {
    const where = { id };
    const found = kind === "bay" ? await tx.bay.findUnique({ where }) : await tx.technician.findUnique({ where });
    if (!found) throw notFound(kind === "bay" ? "Bay" : "Technician");
    if (!isActive) {
      const blocking = await tx.appointment.count({
        where: { [FOREIGN_KEY[kind]]: id, status: { not: "CANCELLED" }, endAt: { gt: new Date() } },
      });
      if (blocking) {
        throw new HttpError(
          409,
          "RESOURCE_IN_USE",
          `${found.name} has ${blocking} upcoming reservation${blocking > 1 ? "s" : ""} and cannot be marked unavailable.`,
        );
      }
    }
    if (kind === "bay") await tx.bay.update({ where, data: { isActive } });
    else await tx.technician.update({ where, data: { isActive } });
  });
}
