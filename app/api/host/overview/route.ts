import { route } from "@/lib/server/route";
import { overview } from "@/lib/server/team";

export const GET = route((req, { ip }) => overview(req, ip));
