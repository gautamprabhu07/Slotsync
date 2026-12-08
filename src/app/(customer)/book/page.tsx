import { BookingFlow } from "@/components/booking-flow";

export default async function BookPage({ searchParams }: { searchParams: Promise<{ vehicle?: string }> }) {
  return <BookingFlow initialVehicleId={(await searchParams).vehicle} />;
}
