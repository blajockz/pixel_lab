import { importBackup } from "@/lib/server/admin";
import { route } from "@/lib/server/route";

/** Restores a backup (replaces the event's data). */
export const POST = route((req, { ip }) => importBackup(req, ip));
