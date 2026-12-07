import { register } from "@/lib/server/participant";
import { route } from "@/lib/server/route";

/** Welcome desk: registers a phone number for the event. */
export const POST = route((req, { ip }) => register(req, ip));
