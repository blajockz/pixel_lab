"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { getMe, type Me } from "@/lib/api";
import { useLiveState } from "@/lib/use-live";
import { SceneShell } from "../scene-shell";
import { PseudonymStep } from "./setup";
import { Workshop } from "./workshop";

/**
 * Participant area. Requires a session opened with a registered phone number:
 * otherwise sends the visitor back to the check-in page.
 *
 * After choosing their pseudonym, participants enter the studio directly.
 * Categories stay hidden during warm-up / demo, and when the challenge begins
 * the Competition Wizard appears as a one-time pop-up inside the studio.
 */
export function Studio() {
  const router = useRouter();
  const live = useLiveState();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [editingName, setEditingName] = useState(false);

  const toAccess = useCallback(() => router.replace("/access"), [router]);

  useEffect(() => {
    getMe().then(
      (m) => (m ? setMe(m) : toAccess()),
      () => toAccess(),
    );
  }, [toAccess]);

  if (!me || !live) {
    return (
      <div className="grid min-h-dvh place-items-center grid-bg">
        <p className="font-pixel blink text-xl text-lilac">Loading…</p>
      </div>
    );
  }

  const { participant } = me;
  const competitionStarted = live.challenge.status !== "not-started";

  if (!participant.pseudonym || editingName) {
    return (
      <SceneShell tagline="Set up your player">
        <PseudonymStep
          participant={participant}
          competitionStarted={competitionStarted}
          onDone={(p) => {
            setEditingName(false);
            setMe({ ...me, participant: p });
          }}
        />
      </SceneShell>
    );
  }

  return <Workshop me={me} onUnauthorized={toAccess} />;
}
