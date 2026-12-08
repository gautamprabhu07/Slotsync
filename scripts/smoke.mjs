// Production smoke test: node scripts/smoke.mjs https://host
// Creates one fictional appointment through the public API and checks access rules.
import { readFileSync } from "node:fs";

const base = process.argv[2];
const password = /DEMO_PASSWORD = "([^"]+)"/.exec(readFileSync(new URL("../prisma/demo.ts", import.meta.url), "utf8"))[1];
let failures = 0;
const check = (name, pass, detail = "") => {
  if (!pass) failures++;
  console.log(pass ? "PASS" : "FAIL", name, detail);
};

async function session(who) {
  let cookie = "";
  const call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { cookie, origin: base, ...(body ? { "content-type": "application/json" } : {}) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    const set = res.headers.getSetCookie().find((c) => c.startsWith("ss_session="));
    if (set) cookie = set;
    return { status: res.status, cookieHeader: set ?? "", ...(await res.json()) };
  };
  if (who) {
    const login = await call("POST", "/api/auth/login", { email: `${who}@slotsync.test`, password });
    check(`${who} login`, login.status === 200);
    if (who === "asha") {
      check("session cookie flags", /HttpOnly/i.test(login.cookieHeader) && /Secure/i.test(login.cookieHeader) && /SameSite=lax/i.test(login.cookieHeader));
    }
    cookie = cookie.split(";")[0];
  }
  return call;
}

const [asha, rohan, manager, anon] = [await session("asha"), await session("rohan"), await session("manager"), await session()];
const vehicle = (await asha("GET", "/api/vehicles")).data[0];
check("six services", (await asha("GET", "/api/services")).data.length === 6);

const date = new Date(Date.now() + 330 * 60_000 + 86_400_000).toISOString().slice(0, 10);
const avail = await asha("GET", `/api/availability?vehicleId=${vehicle.id}&serviceId=brake&date=${date}`);
const slot = avail.data.slots.find((s) => s.available);
check("availability has open slots", !!slot, date);

const booked = await asha("POST", "/api/appointments", { vehicleId: vehicle.id, serviceId: "brake", startAt: slot.startAt });
check("booking created", booked.status === 201, booked.data && `${booked.data.reference} ${booked.data.bay.name} ${booked.data.technician.name} ${booked.data.startAt}`);
const again = await asha("POST", "/api/appointments", { vehicleId: vehicle.id, serviceId: "brake", startAt: slot.startAt });
check("same vehicle and time rejected", again.status === 409, again.error?.code);

const schedule = await manager("GET", `/api/manager/schedule?date=${date}`);
check("manager schedule shows booking", schedule.data.appointments.some((a) => a.id === booked.data.id));
check("other customer gets 404", (await rohan("GET", `/api/appointments/${booked.data.id}`)).status === 404);
check("customer blocked from manager API", (await asha("GET", "/api/manager/schedule")).status === 403);
check("anonymous blocked", (await anon("GET", "/api/appointments")).status === 401);

// Lifecycle, resources and analytics. Leaves the smoke booking cancelled so it releases capacity.
const id = booked.data.id;
const early = await manager("POST", `/api/appointments/${id}/status`, { fromStatus: "CONFIRMED", toStatus: "CHECKED_IN" });
check("early check-in rejected", early.error?.code === "INVALID_TRANSITION");
const remark = await manager("POST", `/api/appointments/${id}/remarks`, { remark: "Smoke test remark" });
check("manager remark saved", remark.status === 201);
const guard = await manager("PATCH", `/api/manager/resources/bay/${booked.data.bay.id}`, { isActive: false });
check("deactivation guarded", guard.error?.code === "RESOURCE_IN_USE");
const cancelled = await asha("POST", `/api/appointments/${id}/cancel`, {});
check("customer cancel", cancelled.data?.status === "CANCELLED", `${cancelled.data?.events.length} history rows`);
const after = await manager("GET", `/api/manager/schedule?date=${date}`);
check("cancelled booking leaves the schedule", !after.data.appointments.some((a) => a.id === id));
const resources = await manager("GET", "/api/manager/resources");
check("resources", resources.data?.bays.length === 3 && resources.data.technicians.length === 4);
const stats = (await manager("GET", "/api/manager/analytics")).data;
check("analytics from data", stats?.volume.length === 7 && stats.estimatedRevenueInr > 0,
  stats && `revenue ${stats.estimatedRevenueInr}, today ${stats.todayTotal}, in service ${stats.inService}`);

console.log(failures ? `${failures} FAILED` : "all passed");
process.exitCode = failures ? 1 : 0;
