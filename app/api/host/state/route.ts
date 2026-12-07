import { route } from "@/lib/server/route";
import { patchState } from "@/lib/server/team";

/** Host controls: challenge, constraint, switches, speaker guide, awards. */
export const PATCH = route((req, { ip }) => patchState(req, ip));
