"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { getMe, serverNow, type Me } from "@/lib/api";
import { emptyDoc } from "@/lib/pixels";
import { useLiveState } from "@/lib/use-live";
import { SceneShell } from "../scene-shell";
import { readLocalDraft, writeLocalDraft } from "./local-draft";
import { CategoryStep, PseudonymStep } from "./setup";
import { Workshop } from "./workshop";

/**
 * Participant area. Requires a session opened with a registered phone number:
 * otherwise sends the visitor back to the check-in page.
 *
 * Categories stay hidden before the administrator starts the competition:
 * during warm-up / demo, participants enter the studio right after choosing
 * their pseudonym, and categories appear automatically once the competition starts.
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

  // Only ask for a category during setup once the competition has started.
  if (competitionStarted && !participant.category) {
    return (
      <SceneShell tagline="Set up your player">
        <CategoryStep
          participant={participant}
          onBack={() => setEditingName(true)}
          onDone={(p, size) => {
            // Start the chosen canvas unless some work already exists.
            if (!me.draft && !readLocalDraft(p.id)) {
              writeLocalDraft(p.id, { doc: emptyDoc(size), updatedAt: serverNow(), before: null, synced: false });
            }
            setMe({ ...me, participant: p });
          }}
        />
      </SceneShell>
    );
  }

  return <Workshop me={me} onUnauthorized={toAccess} />;
}
