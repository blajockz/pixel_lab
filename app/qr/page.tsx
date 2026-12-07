import type { Metadata } from "next";
import { FeedbackQr } from "@/components/feedback-qr";

export const metadata: Metadata = { title: "Feedback QR code" };

export default function QrPage() {
  return <FeedbackQr />;
}
