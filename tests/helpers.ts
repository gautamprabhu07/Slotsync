/** Shared plumbing for the v1.2 test files. */
import { PrismaClient, type Status } from "@prisma/client";
import { DEMO_PASSWORD } from "../prisma/demo";
import { addDays, istDate, istToUtc } from "../src/lib/time";
import { BASE_URL, TEST_DB_URL } from "./env";

export const db = new PrismaClient({ datasourceUrl: TEST_DB_URL });
export const day = (n: number) => addDays(istDate(), n);
export const at = (n: number, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return istToUtc(day(n), h * 60 + m).toISOString();
};

export function client() {
  let cookie = "";
  const send = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(BASE_URL + path, {
      method,
      headers: { cookie, ...(method === "GET" ? {} : { "content-type": "application/json" }) },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
    const set = res.headers.getSetCookie().find((c) => c.startsWith("ss_session="));
    if (set) cookie = set.split(";")[0];
    return res;
  };
  const json = async (method: string, path: string, body?: unknown) => {
    const res = await send(method, path, body);
    return { status: res.status, ...((await res.json()) as { data?: any; error?: any }) };
  };
  return {
    get: (p: string) => json("GET", p),
    post: (p: string, b?: unknown) => json("POST", p, b),
    raw: (p: string) => send("GET", p),
    login: (who: string) => json("POST", "/api/auth/login", { email: `${who}@slotsync.test`, password: DEMO_PASSWORD }),
  };
}

export async function reset() {
  await db.$executeRaw`TRUNCATE "AppointmentEvent", "Appointment" CASCADE`;
  await db.bay.updateMany({ data: { isActive: true } });
  await db.technician.updateMany({ data: { isActive: true } });
}

/** Three signed-in actors and `count` of Asha's cars registered with the given plate prefix. */
export async function setup(prefix: string, count = 5) {
  await reset();
  const [asha, rohan, manager] = [client(), client(), client()];
  await asha.login("asha");
  await rohan.login("rohan");
  await manager.login("manager");
  const ashaId = (await db.user.findUniqueOrThrow({ where: { email: "asha@slotsync.test" } })).id;
  await db.vehicle.deleteMany({ where: { registrationNumber: { startsWith: prefix } } });
  const cars: string[] = [];
  for (let i = 0; i < count; i++) {
    const v = await db.vehicle.create({
      data: { ownerId: ashaId, manufacturer: "Kia", model: "Sonet", registrationNumber: `${prefix}01AA000${i}`, year: 2022, fuelType: "PETROL" },
    });
    cars.push(v.id);
  }
  let n = 0;
  const fixture = (startAt: string, o: { min?: number; bay?: number; tech?: number; car?: number; status?: Status } = {}) => {
    const min = o.min ?? 30;
    return db.appointment.create({
      data: {
        reference: `SS-${prefix}${String(++n).padStart(4, "0")}`, customerId: ashaId, vehicleId: cars[o.car ?? 0], serviceId: "brake",
        bayId: `bay-${o.bay ?? 1}`, technicianId: `tech-${o.tech ?? o.bay ?? 1}`, startAt: new Date(startAt), durationMin: min,
        endAt: new Date(Date.parse(startAt) + min * 60_000), priceInr: 499, status: o.status ?? "CONFIRMED",
      },
    });
  };
  return { asha, rohan, manager, cars, fixture };
}
