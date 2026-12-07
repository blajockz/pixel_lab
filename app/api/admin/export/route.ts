import { NextResponse } from "next/server";
import { exportBackup } from "@/lib/server/admin";
import { route } from "@/lib/server/route";

/** Full backup of the event as a JSON download. */
export const GET = route(async (req, { ip }) => {
  const json = await exportBackup(req, ip);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  return new NextResponse(json, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="pixel-lab-backup-${stamp}.json"`,
    },
  });
});
