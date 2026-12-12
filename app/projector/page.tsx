import type { Metadata } from "next";
import { ProjectorDashboard } from "@/components/projector-dashboard";

export const metadata: Metadata = {
  title: "Live Projector",
  description: "Live countdown timer, room progress, submission feed, corner QR, and podium ceremony.",
};

export default function ProjectorPage() {
  return <ProjectorDashboard />;
}
