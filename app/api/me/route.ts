import { NextResponse } from "next/server";
import { me, updateProfile } from "@/lib/server/participant";
import { route } from "@/lib/server/route";
import { closeParticipantSession } from "@/lib/server/sessions";

/** The signed-in participant with their draft and submission. */
export const GET = route((req) => me(req));

/** Pseudonym and / or category. */
export const PATCH = route((req, { ip }) => updateProfile(req, ip));

/** Signs out on this device. */
export const DELETE = route(async (req) => {
  const res = NextResponse.json({ ok: true });
  await closeParticipantSession(req, res);
  return res;
});
