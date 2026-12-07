import { buildOpenApiSpec } from "@/lib/openapi";
import { ipIsTrusted, isHttps } from "@/lib/server/core";
import { route } from "@/lib/server/route";

/** OpenAPI 3.0.3 JSON specification for Pixel Lab's essential endpoints. */
export const GET = route(async (req) => {
  const forwarded = ipIsTrusted() ? req.headers.get("x-forwarded-host") : null;
  const host = (forwarded ?? req.headers.get("host") ?? "").split(",")[0].trim();
  const origin = host ? `${isHttps(req) ? "https" : "http"}://${host}` : "/";
  return buildOpenApiSpec(origin);
});
