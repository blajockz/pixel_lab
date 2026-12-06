import type { Metadata } from "next";
import { AccessForm } from "@/components/access-form";
import { SceneShell } from "@/components/scene-shell";

export const metadata: Metadata = { title: "Check-in" };

export default function AccessPage() {
  return (
    <SceneShell>
      <AccessForm />
    </SceneShell>
  );
}
