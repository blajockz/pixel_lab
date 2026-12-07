import { gallery } from "@/lib/server/participant";
import { route } from "@/lib/server/route";

export const GET = route((req, { ip }) => gallery(req, ip));
