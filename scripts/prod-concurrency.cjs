// Races real HTTP bookings against a deployed site using temporary fictional fixtures, then removes them.
// Usage: node --env-file=.env.neon scripts/neon-ipv4.cjs "node scripts/prod-concurrency.cjs https://host"
// Deletes only rows belonging to the two accounts this run creates.
const { randomBytes } = require("node:crypto");
const bcrypt = require("bcryptjs");
const { PrismaClient } = require("@prisma/client");

const base = process.argv[2];
const db = new PrismaClient();
const tag = randomBytes(3).toString("hex");
const password = randomBytes(18).toString("base64url");
const users = [];
const day = (n) => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
const at = (n) => new Date(`${day(n)}T10:00:00+05:30`);
let failed = false;

async function login(email) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ email, password }),
  });
  const cookie = res.headers.getSetCookie()[0].split(";")[0];
  return async (vehicleId, startAt) => {
    const r = await fetch(`${base}/api/appointments`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: base, cookie },
      body: JSON.stringify({ vehicleId, serviceId: "general", startAt: startAt.toISOString() }),
      signal: AbortSignal.timeout(45_000),
    });
    return { status: r.status, ...(await r.json()) };
  };
}

async function main() {
  const passwordHash = await bcrypt.hash(password, 10);
  const cars = [];
  for (const who of ["a", "b"]) {
    const user = await db.user.create({
      data: {
        email: `fixture-${tag}-${who}@slotsync.test`, name: `Concurrency Fixture ${who.toUpperCase()}`, role: "CUSTOMER", passwordHash,
        vehicles: { create: [0, 1, 2, 3, 4].map((i) => ({ manufacturer: "Fixture", model: "Test", registrationNumber: `ZZ${tag}${who}${i}`.toUpperCase(), year: 2024, fuelType: "PETROL" })) },
      },
      include: { vehicles: true },
    });
    users.push(user);
    cars.push(user.vehicles.map((v) => v.id));
  }
  const [a, b] = [await login(users[0].email), await login(users[1].email)];

  // Only use dates that currently hold no reservations.
  const free = [];
  for (let n = 59; n > 30 && free.length < 4; n--) {
    const used = await db.appointment.count({ where: { status: { not: "CANCELLED" }, startAt: { gte: new Date(`${day(n)}T00:00:00+05:30`), lt: new Date(`${day(n + 1)}T00:00:00+05:30`) } } });
    if (!used) free.push(n);
  }

  for (const n of free.slice(0, 3)) {
    const fill = [await a(cars[0][0], at(n)), await a(cars[0][1], at(n))];
    const race = await Promise.all([a(cars[0][2], at(n)), b(cars[1][2], at(n))]);
    const rows = await db.appointment.count({ where: { startAt: at(n), status: { not: "CANCELLED" } } });
    const statuses = race.map((r) => r.status).sort().join("/");
    const loser = race.find((r) => r.status !== 201)?.error?.code;
    const pass = fill.every((r) => r.status === 201) && statuses === "201/409" && rows === 3;
    failed ||= !pass;
    console.log(pass ? "PASS" : "FAIL", `${day(n)} last bay: ${statuses} ${loser}, rows at slot ${rows}`);
  }

  const n = free[3];
  const burst = await Promise.all([...cars[0].map((v) => a(v, at(n))), ...cars[1].map((v) => b(v, at(n)))]);
  const won = burst.filter((r) => r.status === 201).length;
  const rows = await db.appointment.count({ where: { startAt: at(n), status: { not: "CANCELLED" } } });
  const pass = won === 3 && rows === 3 && burst.every((r) => r.status === 201 || r.status === 409);
  failed ||= !pass;
  console.log(pass ? "PASS" : "FAIL", `${day(n)} burst of 10: ${burst.map((r) => r.status).join(" ")}, rows at slot ${rows}`);
}

async function cleanup() {
  const ids = users.map((u) => u.id);
  if (!ids.length) return;
  const appointments = await db.appointment.deleteMany({ where: { customerId: { in: ids } } });
  await db.vehicle.deleteMany({ where: { ownerId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  const left = await db.user.count({ where: { email: { startsWith: `fixture-${tag}` } } });
  console.log(`cleanup: removed ${appointments.count} fixture appointments, ${ids.length} accounts; remaining ${left}`);
}

main()
  .catch((e) => { failed = true; console.error(e.message); })
  .finally(async () => {
    await cleanup();
    await db.$disconnect();
    process.exitCode = failed ? 1 : 0;
  });
