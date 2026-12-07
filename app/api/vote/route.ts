import { vote } from "@/lib/server/participant";
import { route } from "@/lib/server/route";

export const POST = route((req, { ip }) => vote(req, ip));
