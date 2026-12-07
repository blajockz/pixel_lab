import { access } from "@/lib/server/participant";
import { route } from "@/lib/server/route";

/** Check-in with a registered phone number: opens a session (httpOnly cookie). */
export const POST = route((req, { ip }) => access(req, ip));
