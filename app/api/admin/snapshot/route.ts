import { snapshot } from "@/lib/server/admin";
import { route } from "@/lib/server/route";

export const GET = route((req, { ip }) => snapshot(req, ip));
