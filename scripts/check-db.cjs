// Verifies scheduling safeguards on whatever DATABASE_URL points to. Leaves no data behind.
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
const LOCK = 7001;

async function main() {
  const ext = await db.$queryRaw`select extversion from pg_extension where extname = 'btree_gist'`;
  const cons = await db.$queryRaw`select conname::text from pg_constraint where conname like 'appointment_%' and contype in ('x','c') order by 1`;
  console.log("postgres", (await db.$queryRaw`show server_version`)[0].server_version, "| btree_gist", ext[0]?.extversion);
  console.log("constraints:", cons.map((c) => c.conname).join(", "));

  const vehicle = await db.vehicle.findFirstOrThrow();
  const base = {
    customerId: vehicle.ownerId, vehicleId: vehicle.id, serviceId: "brake", bayId: "bay-1", technicianId: "tech-1",
    startAt: new Date("2030-01-01T04:30:00Z"), endAt: new Date("2030-01-01T05:00:00Z"), durationMin: 30, priceInr: 499,
  };
  try {
    await db.$transaction(async (tx) => {
      await tx.appointment.create({ data: { ...base, reference: "SS-CHECK1" } });
      await tx.appointment.create({ data: { ...base, reference: "SS-CHECK2" } });
    });
    console.log("FAIL: overlap accepted");
    process.exitCode = 1;
  } catch (e) {
    console.log("overlap insert rejected:", /appointment_no_overlap_\w+/.exec(e.message)?.[0] ?? e.message);
  }

  const events = [];
  const hold = (name) =>
    db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK}::bigint)`;
        events.push(`${name}+`);
        await tx.$queryRaw`select 1 from pg_sleep(0.5)`;
        events.push(`${name}-`);
      },
      { maxWait: 15000, timeout: 20000 },
    );
  await Promise.all([hold("A"), hold("B")]);
  const serialised = /^(A\+ A- B\+ B-|B\+ B- A\+ A-)$/.test(events.join(" "));
  console.log("advisory lock serialises:", serialised, `(${events.join(" ")})`);
  console.log("leftover check rows:", await db.appointment.count({ where: { reference: { startsWith: "SS-CHECK" } } }));
}

main().finally(() => db.$disconnect());
