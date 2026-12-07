import type { Metadata } from "next";
import { FeedbackForm } from "@/components/feedback-form";
import { SceneShell } from "@/components/scene-shell";

export const metadata: Metadata = {
  title: "Feedback",
  description: "Tell the N7GD team how Pixel Lab went: a rating, a comment and, if you like, a few photos.",
};

export default function FeedbackPage() {
  return (
    <SceneShell tagline="Your feedback">
      <FeedbackForm />
    </SceneShell>
  );
}
