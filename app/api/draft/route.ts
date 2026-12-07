import { saveDraft } from "@/lib/server/participant";
import { route } from "@/lib/server/route";

/** Autosave of the work in progress (newest copy wins). */
export const PUT = route((req, { ip }) => saveDraft(req, ip));
