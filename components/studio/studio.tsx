"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { getMe, serverNow, type Me } from "@/lib/api";
import { emptyDoc } from "@/lib/pixels";
import { SceneShell } from "../scene-shell";
import { readLocalDraft, writeLocalDraft } from "./local-draft";
import { CategoryStep, PseudonymStep } from "./setup";
import { Workshop } from "./workshop";

/**
 * Participant area. Requires a session opened with a registered phone number:
 * otherwise sends the visitor back to the check-in page.
 */
export function Studio() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [editingName, setEditingName] = useState(false);

  const toAccess = useCallback(() => router.replace("/access"), [router]);

  useEffect(() => {
    getMe().then(
      (m) => (m ? setMe(m) : toAccess()),
      () => toAccess(),
    );
  }, [toAccess]);

  if (!me) {
    return (
      <div className="grid min-h-dvh place-items-center grid-bg">
        <p className="font-pixel blink text-xl text-lilac">Loading…</p>
      </div>
    );
  }

  const { participant } = me;

  if (!participant.pseudonym || editingName) {
    return (
      <SceneShell tagline="Set up your player">
        <PseudonymStep
          participant={participant}
          onDone={(p) => {
            setEditingName(false);
            setMe({ ...me, participant: p });
          }}
        />
      </SceneShell>
    );
  }

  if (!participant.category) {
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
