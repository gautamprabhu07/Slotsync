import { Prisma } from "@prisma/client";
import { vehicleDto } from "@/lib/appointments";
import { vehicleSchema } from "@/lib/contract";
import { db } from "@/lib/db";
import { HttpError, body, ok, requireUser, route } from "@/lib/http";

export const GET = route(async () => {
  const user = await requireUser("CUSTOMER");
  const vehicles = await db.vehicle.findMany({ where: { ownerId: user.id }, orderBy: { createdAt: "asc" } });
  return ok(vehicles.map(vehicleDto));
});

export const POST = route(async (req) => {
  const user = await requireUser("CUSTOMER");
  const data = await body(req, vehicleSchema);
  try {
    const vehicle = await db.vehicle.create({ data: { ...data, ownerId: user.id } });
    return ok(vehicleDto(vehicle), 201);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw new HttpError(409, "DUPLICATE_REGISTRATION", "This registration number is already registered.", {
        registrationNumber: "Already registered",
      });
    }
    throw e;
  }
});
