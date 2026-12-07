import { submit } from "@/lib/server/participant";
import { route } from "@/lib/server/route";

/** Final submission (distinct from the autosave). */
export const POST = route((req, { ip }) => submit(req, ip));
