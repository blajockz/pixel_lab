import type { Metadata } from "next";
import { Organizer } from "@/components/organizer/organizer";

export const metadata: Metadata = { title: "Organizer" };

export default function OrganizerPage() {
  return <Organizer />;
}
