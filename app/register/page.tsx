import type { Metadata } from "next";
import { RegisterForm } from "@/components/register-form";
import { SceneShell } from "@/components/scene-shell";

export const metadata: Metadata = { title: "Registration" };

export default function RegisterPage() {
  return (
    <SceneShell tagline="Workshop registration">
      <RegisterForm />
    </SceneShell>
  );
}
