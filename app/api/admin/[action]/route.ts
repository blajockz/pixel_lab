import { adminAction } from "@/lib/server/admin";
import { route } from "@/lib/server/route";

/** Every administrator action: POST /api/admin/<action> with a JSON body. */
export const POST = route((req, { ip, params }) => adminAction(req, ip, params.action));
