/** Idempotent reference and demo data. All people and vehicles are fictional. Never deletes anything. */
import { PrismaClient, type Role } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();
export const DEMO_PASSWORD = "SlotSync@123";

const services = [
  ["general", "General service", "Scheduled maintenance: fluids, filters, brakes and a road test.", 90, 1499],
  ["oil", "Oil and filter change", "Engine oil drain and refill with a new oil filter.", 60, 899],
  ["brake", "Brake inspection", "Pads, discs, lines and fluid level checked and reported.", 30, 499],
  ["alignment", "Wheel alignment", "Computerised alignment to correct pull and uneven tyre wear.", 45, 799],
  ["inspection", "Full vehicle inspection", "Multi-point check of mechanical, electrical and body condition.", 120, 1999],
  ["ac", "AC maintenance", "Cooling performance test, cabin filter and refrigerant top-up.", 60, 1299],
] as const;

async function main() {
  for (const [id, name, description, durationMin, priceInr] of services) {
    const data = { name, description, durationMin, priceInr };
    await db.service.upsert({ where: { id }, update: data, create: { id, ...data } });
  }
  for (const n of [1, 2, 3]) {
    await db.bay.upsert({ where: { id: `bay-${n}` }, update: {}, create: { id: `bay-${n}`, name: `Bay ${n}` } });
  }
  const techs = ["Arjun Rao", "Meera Nair", "Imran Shaikh", "Kavya Hegde"];
  for (const [i, name] of techs.entries()) {
    await db.technician.upsert({ where: { id: `tech-${i + 1}` }, update: {}, create: { id: `tech-${i + 1}`, name } });
  }
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const user = (email: string, name: string, role: Role) =>
    db.user.upsert({ where: { email }, update: { passwordHash }, create: { email, name, role, passwordHash } });
  await user("manager@slotsync.test", "Neha Kulkarni", "MANAGER");
  const asha = await user("asha@slotsync.test", "Asha Menon", "CUSTOMER");
  const rohan = await user("rohan@slotsync.test", "Rohan Das", "CUSTOMER");
  const vehicles = [
    [asha.id, "Tata", "Nexon EV", "KA01DE1234", 2023, "ELECTRIC"],
    [asha.id, "Honda", "City", "KA05MN4821", 2019, "PETROL"],
    [rohan.id, "Hyundai", "Creta", "KA03HJ9090", 2021, "DIESEL"],
  ] as const;
  for (const [ownerId, manufacturer, model, registrationNumber, year, fuelType] of vehicles) {
    await db.vehicle.upsert({
      where: { registrationNumber },
      update: {},
      create: { ownerId, manufacturer, model, registrationNumber, year, fuelType },
    });
  }
}

main()
  .then(() => console.log("Seed complete"))
  .finally(() => db.$disconnect());
