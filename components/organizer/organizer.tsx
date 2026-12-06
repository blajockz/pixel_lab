"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  getOverview,
  isOrganizerSignedIn,
  organizerSignIn,
  organizerSignOut,
  patchState,
  resetMockData,
  type Overview,
  type StatePatch,
} from "@/lib/api";
import { CONSTRAINTS, categoryName, constraintInfo, CATEGORIES } from "@/lib/catalog";
import { docToGrid, downloadDataUrl, gridToPngDataUrl, safeFilename } from "@/lib/pixels";
import { useLiveState } from "@/lib/use-live";
import type { ConstraintId, EventState } from "@/lib/types";
import { Artwork } from "../artwork";
import { N7gdLogo } from "../n7gd-logo";
import { PixelIcon } from "../pixel-icon";
import { SceneShell, Wordmark } from "../scene-shell";
import { ChallengeTimer, Modal, Switch, Toast } from "../ui";
import { GuidePanel } from "./guide-panel";

function Login({ onDone }: { onDone: () => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <SceneShell tagline="Organizer & speaker panel">
      <form
        className="panel pop-in w-full max-w-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await organizerSignIn(pin);
            onDone();
          } catch (err) {
            setError(err instanceof ApiError ? err.message : "Sign-in failed.");
            setBusy(false);
          }
        }}
      >
        <div className="panel-header">
          <PixelIcon name="star" size={18} />
          <h2>Team access</h2>
        </div>
        <div className="space-y-4 p-5">
          <div>
            <label htmlFor="pin" className="label">
              Organizer PIN
            </label>
            <input
              id="pin"
              className="input font-mono"
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              aria-invalid={!!error}
              autoFocus
            />
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            <p className="mt-2 text-xs text-muted">Ask the event administrator if you don&apos;t have the PIN.</p>
          </div>
          <button type="submit" className="btn btn-primary w-full" disabled={busy}>
            {busy ? "Checking…" : "Sign in"}
          </button>
        </div>
      </form>
    </SceneShell>
  );
}

export function Card({ title, icon, children, className }: { title: string; icon: Parameters<typeof PixelIcon>[0]["name"]; children: React.ReactNode; className?: string }) {
  return (
    <section className={`panel-dark ${className ?? ""}`}>
      <h2 className="font-pixel flex items-center gap-2 border-b-[3px] border-ink bg-night-3 px-3 py-2 text-lg font-semibold">
        <PixelIcon name={icon} size={16} /> {title}
      </h2>
      <div className="space-y-3 p-3">{children}</div>
    </section>
  );
}

export function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="panel-dark px-3 py-2">
      <div className="font-pixel text-2xl font-bold text-cyan">{value}</div>
      <div className="text-xs text-lilac">{label}</div>
    </div>
  );
}

export function LiveControl({ state, run }: { state: EventState; run: (p: StatePatch, msg?: string) => void }) {
  const [selected, setSelected] = useState<ConstraintId>("one-hue");
  const [duration, setDuration] = useState(state.challenge.durationMin);
  const current = constraintInfo(state.constraint?.id);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Creative challenge" icon="clock">
        <div className="flex flex-wrap items-center gap-3">
          <ChallengeTimer challenge={state.challenge} />
          <span className="text-sm text-lilac">
            {state.challenge.status === "running"
              ? "Running"
              : state.challenge.status === "ended"
                ? "Ended"
                : "Not started (participants can warm up / follow the demo)"}
          </span>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="duration" className="label text-sm">
              Duration (min)
            </label>
            <input
              id="duration"
              type="number"
              min={5}
              max={120}
              className="input !w-24"
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
              disabled={state.challenge.status === "running"}
            />
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={state.challenge.status === "running"}
            onClick={() => run({ challenge: { action: "start", durationMin: duration } }, "Challenge started")}
          >
            <PixelIcon name="play" size={14} /> Start
          </button>
          <button
            type="button"
            className="btn"
            disabled={state.challenge.status !== "running"}
            onClick={() => run({ challenge: { action: "end" } }, "Challenge ended")}
          >
            <PixelIcon name="pause" size={14} /> End
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={state.challenge.status === "not-started"}
            onClick={() => run({ challenge: { action: "reset" } }, "Timer reset")}
          >
            Reset
          </button>
        </div>
      </Card>

      <Card title="Opening & closing" icon="send">
        <Switch
          checked={state.submissionsOpen}
          onChange={(v) => run({ submissionsOpen: v }, v ? "Submissions open" : "Submissions closed")}
          label="Submissions"
          description="Participants can send their final artwork."
        />
        <Switch
          checked={state.galleryOpen}
          onChange={(v) => run({ galleryOpen: v }, v ? "Gallery open" : "Gallery closed")}
          label="Gallery"
          description="Participants can browse all artworks."
        />
        <Switch
          checked={state.votingOpen}
          onChange={(v) => run({ votingOpen: v }, v ? "Voting open" : "Voting closed")}
          label="Public vote"
          description="One vote per participant, never for their own artwork."
        />
      </Card>

      <Card title="Surprise constraint" icon="bolt" className="lg:col-span-2">
        <p className="text-sm text-lilac">
          Announce it around <strong className="text-cream">14:35</strong>, halfway through the challenge. A “before”
          copy of every artwork is saved automatically. Technical constraints are enforced in the editor; creative ones
          are shown as instructions.
        </p>
        {current && (
          <div className="flex flex-wrap items-center gap-3 border-[3px] border-ink bg-magenta px-3 py-2 text-ink">
            <span className="font-pixel font-bold">Live: {current.name}</span>
            <span className="text-sm">{current.instruction}</span>
            <button
              type="button"
              className="btn btn-sm ml-auto"
              onClick={() => run({ constraint: null }, "Constraint cleared")}
            >
              Clear
            </button>
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" role="radiogroup" aria-label="Constraints">
          {CONSTRAINTS.map((c) => (
            <label key={c.id} className="choice !items-start !justify-start !gap-0 !p-2.5 text-ink">
              <input
                type="radio"
                name="constraint"
                className="sr-only"
                checked={selected === c.id}
                onChange={() => setSelected(c.id)}
              />
              <span className="flex flex-col">
                <span>{c.name}</span>
                <span className="font-sans text-xs font-normal opacity-80">
                  {c.kind === "technical" ? "Editor rule" : "Creative instruction"}
                </span>
              </span>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-magenta"
            onClick={() => run({ constraint: selected }, `Announced: ${constraintInfo(selected)?.name}`)}
          >
            <PixelIcon name="bolt" size={14} /> Announce to everyone
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setSelected(CONSTRAINTS[Math.floor(Math.random() * CONSTRAINTS.length)].id)}
          >
            Random pick
          </button>
        </div>
      </Card>
    </div>
  );
}

export function Artworks({ overview, state, run }: { overview: Overview; state: EventState; run: (p: StatePatch, msg?: string) => void }) {
  const maxVotes = Math.max(0, ...overview.submissions.map((s) => s.votes));
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card title="Results" icon="star">
          <p className="text-sm text-lilac">
            Jury (the two speakers) picks <strong className="text-cream">Best pixel art</strong> and{" "}
            <strong className="text-cream">Most creative</strong> with the artwork buttons below. The{" "}
            <strong className="text-cream">Public prize</strong> goes to the most voted artwork.
          </p>
          <Switch
            checked={state.awards.revealed}
            onChange={(v) => run({ awards: { revealed: v } }, v ? "Results revealed" : "Results hidden")}
            label="Reveal results in the gallery"
          />
          <Link href="/gallery" target="_blank" className="btn btn-cyan w-full">
            <PixelIcon name="gallery" size={16} /> Open gallery for the projector
          </Link>
        </Card>
        <Card title="Jury criteria" icon="check">
          <ul className="space-y-1 text-sm">
            <li>
              <strong>Readability</strong>: recognisable at small size?
            </li>
            <li>
              <strong>Palette</strong>: colours used consistently?
            </li>
            <li>
              <strong>Creativity</strong>: original idea or treatment?
            </li>
            <li>
              <strong>Constraint</strong>: integrated in a relevant way?
            </li>
          </ul>
        </Card>
      </div>

      {overview.submissions.length === 0 ? (
        <p className="panel-dark p-6 text-center">No submissions yet.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {overview.submissions.map((s) => (
            <article key={s.id} className="panel flex flex-col">
              <div className="flex items-center gap-2 border-b-[3px] border-ink bg-violet-deep px-3 py-1.5 text-white">
                <span className="font-pixel text-lg font-bold">#{s.number}</span>
                <span className="min-w-0 flex-1 truncate font-semibold">{s.title}</span>
                {s.hidden && <span className="badge !bg-danger" title="Hidden from the public gallery by the administrator">Hidden</span>}
                <span className={`badge ${s.votes === maxVotes && maxVotes > 0 ? "!bg-sun" : ""}`}>
                  <PixelIcon name="heart" size={12} /> {s.votes}
                </span>
              </div>
              <div className={`grid gap-2 p-3 ${s.before ? "grid-cols-2" : ""}`}>
                {s.before && (
                  <figure>
                    <Artwork doc={s.before} label={`${s.title}, before the constraint`} />
                    <figcaption className="text-center text-xs">Before</figcaption>
                  </figure>
                )}
                <figure>
                  <Artwork doc={s.doc} label={s.title} />
                  {s.before && <figcaption className="text-center text-xs">After</figcaption>}
                </figure>
              </div>
              <div className="space-y-2 px-3 pb-3 text-sm">
                <p>
                  <strong>{s.pseudonym}</strong> · {categoryName(s.category)}
                  {s.constraintId ? ` · ${constraintInfo(s.constraintId)?.name}` : ""}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {(["bestPixelArt", "mostCreative"] as const).map((k) => {
                    const on = state.awards[k] === s.id;
                    return (
                      <button
                        key={k}
                        type="button"
                        className={`btn btn-sm ${on ? "btn-primary" : ""}`}
                        aria-pressed={on}
                        disabled={s.hidden}
                        title={s.hidden ? "Hidden artworks cannot receive awards" : undefined}
                        onClick={() => run({ awards: { [k]: on ? null : s.id } })}
                      >
                        {k === "bestPixelArt" ? "Best art" : "Most creative"}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost w-full"
                  onClick={() =>
                    downloadDataUrl(
                      gridToPngDataUrl(docToGrid(s.doc), s.doc.size, 16),
                      `${String(s.number).padStart(2, "0")}-${safeFilename(s.pseudonym)}-${safeFilename(s.title)}.png`,
                    )
                  }
                >
                  <PixelIcon name="download" size={14} /> PNG
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

type Tab = "live" | "guide" | "artworks";

export function Organizer() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>("live");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const state = useLiveState();

  useEffect(() => {
    // Read once on mount: the flag lives in browser storage.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSignedIn(isOrganizerSignedIn());
  }, []);

  const refresh = useCallback(() => {
    getOverview().then(setOverview, (err) => {
      if (err instanceof ApiError && err.status === 401) setSignedIn(false);
    });
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    refresh();
    const id = setInterval(refresh, 3000);
    return () => clearInterval(id);
  }, [signedIn, refresh, state?.version]);

  const run = useCallback((patch: StatePatch, msg?: string) => {
    try {
      patchState(patch);
      if (msg) setToast(msg);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setSignedIn(false);
    }
  }, []);

  if (signedIn === null) return null;
  if (!signedIn) return <Login onDone={() => setSignedIn(true)} />;

  const tabs: { id: Tab; label: string; icon: Parameters<typeof PixelIcon>[0]["name"] }[] = [
    { id: "live", label: "Live control", icon: "bolt" },
    { id: "guide", label: "Speaker guide", icon: "pencil" },
    { id: "artworks", label: `Artworks${overview ? ` (${overview.submissions.length})` : ""}`, icon: "gallery" },
  ];

  return (
    // The guide editor fills exactly one screen (like the studio), so the canvas fits.
    <div className={`grid-bg flex min-h-dvh flex-col ${tab === "guide" ? "lg:h-dvh" : ""}`}>
      <header className="flex flex-wrap items-center gap-3 border-b-4 border-ink bg-night-2 px-4 py-2">
        <N7gdLogo className="w-[64px]" />
        <Wordmark size="sm" />
        <span className="badge !bg-sun">Organizer</span>
        <nav className="ml-auto flex flex-wrap gap-2" aria-label="Sections">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className="btn btn-sm btn-ghost"
              aria-pressed={tab === t.id}
              onClick={() => setTab(t.id)}
            >
              <PixelIcon name={t.icon} size={14} /> {t.label}
            </button>
          ))}
          <button
            type="button"
            className="btn btn-sm btn-ghost !px-2"
            title="Sign out"
            aria-label="Sign out"
            onClick={() => {
              organizerSignOut();
              setSignedIn(false);
            }}
          >
            <PixelIcon name="logout" size={14} />
          </button>
        </nav>
      </header>

      {overview && (
        <div className="grid shrink-0 grid-cols-2 gap-3 px-4 pt-4 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Registered" value={overview.registrations} />
          <Stat label="Checked in" value={overview.participants} />
          <Stat label="Online now" value={overview.online} />
          <Stat label="Submitted" value={overview.submissions.length} />
          <Stat label="Votes cast" value={overview.votesCast} />
          <Stat
            label="By category"
            value={CATEGORIES.map((c) => overview.byCategory[c.id] ?? 0).join(" / ")}
          />
        </div>
      )}

      <main className="flex min-h-0 flex-1 flex-col p-4">
        {!state ? null : tab === "live" ? (
          <>
            <LiveControl state={state} run={run} />
            <div className="mt-6 text-right">
              <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirmReset(true)}>
                <PixelIcon name="trash" size={14} /> Reset prototype data
              </button>
            </div>
          </>
        ) : tab === "guide" ? (
          <GuidePanel state={state} run={run} />
        ) : overview ? (
          <Artworks overview={overview} state={state} run={run} />
        ) : null}
      </main>

      <Modal open={confirmReset} onClose={() => setConfirmReset(false)} title="Reset prototype data?" icon="trash">
        <p className="mb-4">
          Deletes every registration, drawing, submission and vote stored in this browser. Use it between rehearsals.
        </p>
        <div className="flex justify-end gap-3">
          <button type="button" className="btn" onClick={() => setConfirmReset(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              resetMockData();
              setConfirmReset(false);
              refresh();
              setToast("Prototype data reset");
            }}
          >
            Reset
          </button>
        </div>
      </Modal>
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}
