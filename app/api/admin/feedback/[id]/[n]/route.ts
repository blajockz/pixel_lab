import { feedbackPhoto } from "@/lib/server/feedback";
import { route } from "@/lib/server/route";

/** One feedback photo from the private bucket (administrator only). */
export const GET = route((req, { ip, params }) => feedbackPhoto(req, ip, params));
