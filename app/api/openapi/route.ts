import { buildOpenApiSpec } from "@/lib/openapi";
import { HttpError, ipIsTrusted, isHttps } from "@/lib/server/core";
import { route } from "@/lib/server/route";
import { readTeam } from "@/lib/server/sessions";

/**
 * OpenAPI 3.0.3 JSON specification for Pixel Lab's essential endpoints.
 * A map of the API helps attackers too: outside local development only a
 * signed-in administrator gets it (anyone else sees "not found").
 */
export const GET = route(async (req) => {
  if (process.env.NODE_ENV !== "development") {
    const team = await readTeam(req);
    if (team?.role !== "admin") throw new HttpError(404, "Not found.");
  }
  const forwarded = ipIsTrusted() ? req.headers.get("x-forwarded-host") : null;
  const host = (forwarded ?? req.headers.get("host") ?? "").split(",")[0].trim();
  const origin = host ? `${isHttps(req) ? "https" : "http"}://${host}` : "/";
  return buildOpenApiSpec(origin);
});
