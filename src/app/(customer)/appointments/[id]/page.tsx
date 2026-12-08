import { Tracking } from "@/components/tracking";

export default async function AppointmentPage({ params }: { params: Promise<{ id: string }> }) {
  return <Tracking id={(await params).id} />;
}
