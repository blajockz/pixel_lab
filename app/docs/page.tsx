import type { Metadata } from "next";
import { SwaggerDocs } from "@/components/swagger-docs";

export const metadata: Metadata = {
  title: "API & Navigation Docs",
  description: "Essential route directory and interactive Swagger UI for Pixel Lab testers.",
  robots: { index: false, follow: false },
};

export default function DocsPage() {
  return <SwaggerDocs />;
}
