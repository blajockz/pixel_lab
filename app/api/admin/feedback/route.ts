import { listFeedback } from "@/lib/server/feedback";
import { route } from "@/lib/server/route";

/** Every feedback entry, newest first (administrator only). */
export const GET = route((req, { ip }) => listFeedback(req, ip));
