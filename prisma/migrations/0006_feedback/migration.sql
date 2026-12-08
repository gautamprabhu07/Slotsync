-- Additive: earlier releases ignore this table.
CREATE TABLE "ServiceFeedback" (
    "appointmentId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ServiceFeedback_pkey" PRIMARY KEY ("appointmentId"),
    CONSTRAINT "ServiceFeedback_rating_check" CHECK ("rating" BETWEEN 1 AND 5),
    CONSTRAINT "ServiceFeedback_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
