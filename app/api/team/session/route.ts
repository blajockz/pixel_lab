import { route } from "@/lib/server/route";
import { teamRole, teamSignIn, teamSignOut } from "@/lib/server/team";

/** The team role of this browser (host / admin) or null. */
export const GET = route((req) => teamRole(req));

/** PIN sign-in for hosts and the administrator. */
export const POST = route((req, { ip }) => teamSignIn(req, ip));

export const DELETE = route((req) => teamSignOut(req));
