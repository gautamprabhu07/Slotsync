import { Reschedule } from "@/components/reschedule";

export default async function ReschedulePage({ params }: { params: Promise<{ id: string }> }) {
  return <Reschedule id={(await params).id} />;
}
