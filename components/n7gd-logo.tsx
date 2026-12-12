import Image from "next/image";
import logo from "@/public/brand/n7gd.png";

/** N7GD club logo with its neon glow (re-created in CSS over any backdrop). */
export function N7gdLogo({ className, preload }: { className?: string; preload?: boolean }) {
  return (
    <Image
      src={logo}
      alt="N7GD"
      preload={preload}
      loading="eager"
      unoptimized
      sizes="240px"
      className={`logo-glow h-auto select-none ${className ?? ""}`}
      draggable={false}
    />
  );
}
