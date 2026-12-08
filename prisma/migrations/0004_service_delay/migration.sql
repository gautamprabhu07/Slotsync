-- Additive nullable columns: earlier releases ignore them.
ALTER TABLE "Appointment" ADD COLUMN "etaAt" TIMESTAMPTZ(3);
ALTER TABLE "AppointmentEvent" ADD COLUMN "eta" JSONB;
