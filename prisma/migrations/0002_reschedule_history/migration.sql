-- Additive and nullable, so the previous release keeps working against this schema.
ALTER TABLE "AppointmentEvent" ADD COLUMN "reschedule" JSONB;
