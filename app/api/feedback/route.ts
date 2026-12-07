import { submitFeedback } from "@/lib/server/feedback";
import { route } from "@/lib/server/route";

/** Public feedback form (/feedback): rating + comment, optional name and photos. */
export const POST = route((req, { ip }) => submitFeedback(req, ip));
