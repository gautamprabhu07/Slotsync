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
  call.page = async (path) => {
    const res = await fetch(base + path, { headers: { cookie }, redirect: "manual", signal: AbortSignal.timeout(30_000) });
    return res.status;
  };
  call.raw = async (path) => {
    const res = await fetch(base + path, { headers: { cookie }, signal: AbortSignal.timeout(30_000) });
    return { status: res.status, type: res.headers.get("content-type") ?? "", text: await res.text() };
  };
  return call;
}

const [asha, rohan, manager, anon] = [await session("asha"), await session("rohan"), await session("manager"), await session()];
const vehicle = (await asha("GET", "/api/vehicles")).data[0];
check("six services", (await asha("GET", "/api/services")).data.length === 6);

const date = new Date(Date.now() + 330 * 60_000 + 86_400_000).toISOString().slice(0, 10);
const avail = await asha("GET", `/api/availability?vehicleId=${vehicle.id}&serviceId=brake&date=${date}`);
const slot = avail.data.slots.find((s) => s.available);
check("availability has open slots", !!slot, date);

// Workload rule: expected technician computed from the live schedule before booking.
const before = (await manager("GET", `/api/manager/schedule?date=${date}`)).data.appointments;
const techs = (await manager("GET", "/api/manager/resources")).data.technicians.filter((t) => t.isActive);
const from = Date.parse(slot.startAt);
const to = from + 30 * 60_000;
const jobs = (id) => before.filter((a) => a.technician.id === id);
const load = (id) => jobs(id).reduce((m, a) => m + Date.parse(a.endAt) - Date.parse(a.startAt), 0);
const expected = techs
  .filter((t) => !jobs(t.id).some((a) => Date.parse(a.startAt) < to && from < Date.parse(a.endAt)))
  .map((t) => t.id)
  .sort((x, y) => load(x) - load(y) || x.localeCompare(y))[0];

const booked = await asha("POST", "/api/appointments", { vehicleId: vehicle.id, serviceId: "brake", startAt: slot.startAt });
check("booking created", booked.status === 201, booked.data && `${booked.data.reference} ${booked.data.bay.name} ${booked.data.technician.name} ${booked.data.startAt}`);
check("least-loaded free technician assigned", booked.data?.technician.id === expected, `${booked.data?.technician.id} expected ${expected}`);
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
// Rescheduling, alternatives, heatmap and signed-in pages.
const q = `vehicleId=${vehicle.id}&serviceId=brake&appointmentId=${id}`;
const alts = await asha("GET", `/api/availability/alternatives?${q}&startAt=${encodeURIComponent(slot.startAt)}`);
check("alternative slots", alts.data?.alternatives.length === 3, alts.data?.alternatives.map((a) => a.reason).join("; "));
const target = alts.data.alternatives[0].startAt;
const moved = await asha("POST", `/api/appointments/${id}/reschedule`, { fromStartAt: slot.startAt, startAt: target });
check("reschedule keeps reference", moved.data?.startAt === target && moved.data.reference === booked.data.reference);
const staleMove = await asha("POST", `/api/appointments/${id}/reschedule`, { fromStartAt: slot.startAt, startAt: slot.startAt });
check("stale reschedule rejected", staleMove.error?.code === "STALE_STATUS");
check("other customer cannot reschedule", (await rohan("POST", `/api/appointments/${id}/reschedule`, { fromStartAt: target, startAt: slot.startAt })).status === 404);
const heat = await manager("GET", "/api/manager/heatmap");
check("occupancy heatmap", heat.data?.days.length === 7 && heat.data.days.some((d) => d.buckets.some((b) => b.reservedMin > 0)));
check("customer blocked from heatmap", (await asha("GET", "/api/manager/heatmap")).status === 403);
const customerPages = await Promise.all(["/dashboard", "/book", "/vehicles", `/appointments/${id}`].map(asha.page));
check("customer pages render", customerPages.every((c) => c === 200), customerPages.join(" "));
const managerPages = await Promise.all(["/manager", "/manager/appointments", "/manager/resources", "/manager/analytics"].map(manager.page));
check("manager pages render", managerPages.every((c) => c === 200), managerPages.join(" "));
check("customer redirected from manager pages", (await asha.page("/manager")) === 307);

// Exports.
const ics = await asha.raw(`/api/appointments/${id}/calendar`);
check("calendar export", ics.status === 200 && ics.type.startsWith("text/calendar") && ics.text.includes(`UID:${id}@slotsync`) && ics.text.includes("SEQUENCE:1"));
check("other customer cannot export calendar", (await rohan.raw(`/api/appointments/${id}/calendar`)).status === 404);
const csv = await manager.raw(`/api/manager/export?from=${date}&to=${date}`);
check("CSV export", csv.status === 200 && csv.type.startsWith("text/csv") && csv.text.includes(booked.data.reference));
check("customer blocked from CSV", (await asha.raw("/api/manager/export")).status === 403);

const cancelled = await asha("POST", `/api/appointments/${id}/cancel`, {});
check("customer cancel", cancelled.data?.status === "CANCELLED", `${cancelled.data?.events.length} history rows`);
const after = await manager("GET", `/api/manager/schedule?date=${date}`);
check("cancelled booking leaves the schedule", !after.data.appointments.some((a) => a.id === id));
const resources = await manager("GET", "/api/manager/resources");
check("resources", resources.data?.bays.length === 3 && resources.data.technicians.length === 4);
const stats = (await manager("GET", "/api/manager/analytics")).data;
check("analytics from data", stats?.volume.length === 7 && stats.estimatedRevenueInr > 0,
  stats && `revenue ${stats.estimatedRevenueInr}, today ${stats.todayTotal}, in service ${stats.inService}`);

// Waitlist: join, claim and withdraw. The claimed booking is cancelled afterwards.
const later = new Date(Date.now() + 330 * 60_000 + 40 * 86_400_000).toISOString().slice(0, 10);
const want = { vehicleId: vehicle.id, serviceId: "brake", date: later, fromMin: 600, toMin: 720 };
const entry = await asha("POST", "/api/waitlist", want);
check("waitlist join with opportunities", entry.status === 201 && entry.data.opportunities.length > 0, later);
check("duplicate waitlist entry rejected", (await asha("POST", "/api/waitlist", want)).error?.code === "WAITLIST_DUPLICATE");
const startAt = entry.data.opportunities[0].startAt;
check("other customer cannot claim", (await rohan("POST", `/api/waitlist/${entry.data.id}/claim`, { startAt })).status === 404);
const claimed = await asha("POST", `/api/waitlist/${entry.data.id}/claim`, { startAt });
check("waitlist claim books", claimed.status === 201, claimed.data?.reference);
check("second claim rejected", (await asha("POST", `/api/waitlist/${entry.data.id}/claim`, { startAt })).error?.code === "WAITLIST_CLOSED");
const converted = (await asha("GET", "/api/waitlist")).data.find((e) => e.id === entry.data.id);
check("entry converted", converted?.status === "CONVERTED" && converted.appointmentId === claimed.data.id);
check("claimed booking cancelled", (await asha("POST", `/api/appointments/${claimed.data.id}/cancel`, {})).data?.status === "CANCELLED");
const second = await asha("POST", "/api/waitlist", want);
check("waitlist withdraw", (await asha("POST", `/api/waitlist/${second.data.id}/withdraw`, {})).data?.status === "WITHDRAWN");

// Delay management needs a job on the floor, so book today's first free slot and walk it to completion.
const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const open = (await asha("GET", `/api/availability?vehicleId=${vehicle.id}&serviceId=brake&date=${today}`)).data.slots.find((x) => x.available);
if (!open) console.log("SKIP delay checks: no free slot left today");
else {
  const job = (await asha("POST", "/api/appointments", { vehicleId: vehicle.id, serviceId: "brake", startAt: open.startAt })).data;
  const revised = new Date(Date.parse(job.endAt) + 60 * 60_000).toISOString();
  const eta = (from) => ({ fromEstimatedCompletionAt: from, estimatedCompletionAt: revised, reason: "Smoke test: part delayed" });
  check("no ETA before check-in", (await manager("POST", `/api/appointments/${job.id}/eta`, eta(null))).error?.code === "ETA_NOT_ALLOWED");
  const step = (fromStatus, toStatus) => manager("POST", `/api/appointments/${job.id}/status`, { fromStatus, toStatus });
  await step("CONFIRMED", "CHECKED_IN");
  check("customer cannot set ETA", (await asha("POST", `/api/appointments/${job.id}/eta`, eta(null))).status === 403);
  const set = await manager("POST", `/api/appointments/${job.id}/eta`, eta(null));
  check("ETA revised", set.data?.estimatedCompletionAt === revised && Array.isArray(set.data.delayRisk), `${set.data?.delayRisk?.length} downstream warnings`);
  check("stale ETA rejected", (await manager("POST", `/api/appointments/${job.id}/eta`, eta(null))).error?.code === "STALE_STATUS");
  const seen = (await asha("GET", `/api/appointments/${job.id}`)).data;
  check("customer sees ETA, history, unchanged plan and price",
    seen.estimatedCompletionAt === revised && seen.events.some((e) => e.eta) && seen.endAt === job.endAt && seen.priceInr === job.priceInr && seen.delayRisk === null);
  await step("CHECKED_IN", "IN_PROGRESS");
  await step("IN_PROGRESS", "READY_FOR_PICKUP");
  check("job completed", (await step("READY_FOR_PICKUP", "COMPLETED")).data?.status === "COMPLETED");
  const rate = () => asha("POST", `/api/appointments/${job.id}/feedback`, { rating: 5, comment: "Smoke test feedback" });
  check("feedback saved", (await rate()).data?.feedback?.rating === 5);
  check("second feedback rejected", (await rate()).error?.code === "FEEDBACK_NOT_ALLOWED");
}

// Login throttle, using a throwaway unknown email so demo accounts are untouched.
// Each run spends 6 of this address's 30 failures per 15 minutes.
const guess = () =>
  fetch(base + "/api/auth/login", {
    method: "POST",
    headers: { origin: base, "content-type": "application/json" },
    body: JSON.stringify({ email: `smoke-${stamp}@slotsync.test`, password: "wrong-password" }),
    signal: AbortSignal.timeout(30_000),
  });
const stamp = Date.now();
const tries = [];
for (let i = 0; i < 6; i++) tries.push(await guess());
const codes = tries.map((r) => r.status).join(" ");
check("login throttled after five failures", codes === "401 401 401 401 401 429", codes);
const retry = Number(tries[5].headers.get("retry-after"));
check("retry-after returned", retry > 0 && retry <= 900, `${retry}s`);
await session("asha");

console.log(failures ? `${failures} FAILED` : "all passed");
process.exitCode = failures ? 1 : 0;
