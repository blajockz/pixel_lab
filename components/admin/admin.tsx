"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  adminSignIn,
  adminSignOut,
  adminUpdatePlatform,
  getAdminSnapshot,
  isAdminSignedIn,
  patchState,
  type AdminSnapshot,
  type Overview,
  type PlatformPatch,
  type StatePatch,
} from "@/lib/api";
import { CATEGORIES, categoryName, constraintInfo } from "@/lib/catalog";
import { galleryFromOverview } from "@/lib/podium";
import type { EventState } from "@/lib/types";
import { useLiveState } from "@/lib/use-live";
import { N7gdLogo } from "../n7gd-logo";
import { Artworks, Card, LiveControl, Stat } from "../organizer/organizer";
import { GuidePanel } from "../organizer/guide-panel";
import { PixelIcon, type IconName } from "../pixel-icon";
import { PodiumCeremony } from "../podium-ceremony";
import { SceneShell, Wordmark } from "../scene-shell";
import { ChallengeTimer, Switch, Toast } from "../ui";
import { ArtworksAdmin, VotesAdmin } from "./content";
import { FeedbackAdmin } from "./feedback";
import { ParticipantsAdmin, RegistrationsAdmin } from "./people";
import { ActivityAdmin, DataAdmin, SecurityAdmin, SettingsAdmin } from "./settings";
import { ConfirmDialog, fmtTime, type ConfirmRequest } from "./shared";

function Login({ onDone }: { onDone: () => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <SceneShell tagline="Administration">
      <form
        className="panel pop-in w-full max-w-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await adminSignIn(pin);
            onDone();
          } catch (err) {
            setError(err instanceof ApiError ? err.message : "Sign-in failed.");
            setBusy(false);
          }
        }}
      >
        <div className="panel-header">
          <PixelIcon name="shield" size={18} />
          <h2>Administrator access</h2>
        </div>
        <div className="space-y-4 p-5">
          <div>
            <label htmlFor="admin-pin" className="label">
              Administrator PIN
            </label>
            <input
              id="admin-pin"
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
          </div>
          <button type="submit" className="btn btn-primary w-full" disabled={busy}>
            {busy ? "Checking…" : "Sign in"}
          </button>
        </div>
      </form>
    </SceneShell>
  );
}

/** Optimistic state overlay applied immediately while a toggle request is in flight. */
export type OptimisticPatch = PlatformPatch & Pick<StatePatch, "submissionsOpen" | "galleryOpen" | "votingOpen" | "awards">;

function applyOptimistic(base: EventState, patch: OptimisticPatch): EventState {
  return {
    ...base,
    ...(patch.registrationOpen !== undefined ? { registrationOpen: patch.registrationOpen } : {}),
    ...(patch.checkInOpen !== undefined ? { checkInOpen: patch.checkInOpen } : {}),
    ...(patch.categories !== undefined ? { categories: patch.categories } : {}),
    ...(patch.maintenance ? { maintenance: { ...base.maintenance, ...patch.maintenance } } : {}),
    ...(patch.submissionsOpen !== undefined ? { submissionsOpen: patch.submissionsOpen } : {}),
    ...(patch.galleryOpen !== undefined ? { galleryOpen: patch.galleryOpen } : {}),
    ...(patch.votingOpen !== undefined ? { votingOpen: patch.votingOpen } : {}),
    ...(patch.awards ? { awards: { ...base.awards, ...patch.awards } } : {}),
  };
}

function isEventState(v: unknown): v is EventState {
  return !!v && typeof v === "object" && "version" in v && "maintenance" in v && "challenge" in v;
}

/** Runs an administrator action; resolves to true when it succeeded. */
export type Act = (fn: () => unknown, msg?: string, optimistic?: OptimisticPatch) => Promise<boolean>;
export type AskConfirm = (req: ConfirmRequest) => void;

type Tab =
  | "overview"
  | "event"
  | "guide"
  | "registrations"
  | "participants"
  | "artworks"
  | "votes"
  | "settings"
  | "data"
  | "security"
  | "feedback"
  | "activity";

/** The organizer panel's view of the data, built from the admin snapshot. */
function toOverview(s: AdminSnapshot): Overview {
  const byCategory: Overview["byCategory"] = {};
  for (const p of s.participants) if (p.category) byCategory[p.category] = (byCategory[p.category] ?? 0) + 1;
  return {
    registrations: s.registrations.length,
    participants: s.participants.length,
    online: s.online,
    byCategory,
    votesCast: s.votes.length,
    submissions: s.submissions.map((x) => ({
      id: x.id,
      number: x.number,
      title: x.title,
      pseudonym: x.pseudonym,
      category: x.category,
      doc: x.doc,
      before: x.before,
      constraintId: x.constraintId,
      submittedAt: x.submittedAt,
      votes: x.votes,
      hidden: !!x.hidden,
      compliance: x.compliance,
    })),
  };
}

/**
 * Administrator dashboard: full control over the platform — people, artworks,
 * votes, settings, data — plus every host (organizer / speaker) power.
 */
export function Admin() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [snap, setSnap] = useState<AdminSnapshot | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [pending, setPending] = useState<{ id: number; patch: OptimisticPatch }[]>([]);
  const nextPendingId = useRef(1);
  const snapVersion = useRef(0);
  const [tab, setTab] = useState<Tab>("overview");
  const [ceremonyOpen, setCeremonyOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const live = useLiveState();

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {
        setToast("Press F11 to enter fullscreen.");
      });
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    // The session is an httpOnly cookie: ask the server.
    isAdminSignedIn().then(setSignedIn);
  }, []);

  // One snapshot read at a time; a request made meanwhile runs right after.
  const loading = useRef<{ busy: boolean; again: boolean }>({ busy: false, again: false });
  const reload = useCallback(async () => {
    const l = loading.current;
    if (l.busy) {
      l.again = true;
      return;
    }
    l.busy = true;
    try {
      do {
        l.again = false;
        try {
          const next = await getAdminSnapshot();
          snapVersion.current = Math.max(snapVersion.current, next.state.version);
          setSnap(next);
          setLastSyncedAt(Date.now());
        } catch (err) {
          // Only a refused session signs out; a ban, a rate limit or a network
          // hiccup keeps the dashboard open and the next poll retries.
          if (err instanceof ApiError && err.status === 401) {
            setSignedIn(false);
            setSnap(null);
            return;
          }
        }
      } while (l.again);
    } finally {
      l.busy = false;
    }
  }, []);

  // Calm background poll: 15 s on live people/event tabs, 30 s elsewhere.
  // Admin actions still update immediately without waiting for the poll.
  const liveTab =
    tab === "overview" ||
    tab === "event" ||
    tab === "registrations" ||
    tab === "participants" ||
    tab === "artworks" ||
    tab === "votes";
  useEffect(() => {
    if (!signedIn) return;
    void reload();
    const id = setInterval(() => !document.hidden && void reload(), liveTab ? 15_000 : 30_000);
    const wake = () => {
      if (!document.hidden) void reload();
    };
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [signedIn, reload, liveTab]);

  // Throttle external live.version-triggered snapshot reloads to at most once
  // every 8 s so bursts of votes or speaker demo strokes don't hammer the DB.
  const liveVersion = live?.version;
  const lastVersionReload = useRef(0);
  useEffect(() => {
    if (!signedIn || liveVersion === undefined || liveVersion <= snapVersion.current) return;
    const elapsed = Date.now() - lastVersionReload.current;
    const delay = elapsed >= 8_000 ? 0 : 8_000 - elapsed;
    const t = setTimeout(() => {
      if (!document.hidden) {
        lastVersionReload.current = Date.now();
        void reload();
      }
    }, delay);
    return () => clearTimeout(t);
  }, [signedIn, reload, liveVersion]);

  const act = useCallback<Act>(
    async (fn, msg, optimistic) => {
      const opId = optimistic ? nextPendingId.current++ : 0;
      if (optimistic) setPending((list) => [...list, { id: opId, patch: optimistic }]);
      try {
        const result = await fn();
        if (isEventState(result)) {
          snapVersion.current = Math.max(snapVersion.current, result.version);
          setSnap((prev) => (prev && result.version >= prev.state.version ? { ...prev, state: result } : prev));
        } else {
          void reload();
        }
        if (msg) setToast(msg);
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) setSignedIn(false);
        setToast(err instanceof Error ? err.message : "Action failed.");
        return false;
      } finally {
        if (opId) setPending((list) => list.filter((x) => x.id !== opId));
      }
    },
    [reload],
  );

  const run = useCallback(
    (patch: StatePatch, msg?: string) => {
      const opt: OptimisticPatch | undefined =
        patch.submissionsOpen !== undefined || patch.galleryOpen !== undefined || patch.votingOpen !== undefined || patch.awards
          ? {
              ...(patch.submissionsOpen !== undefined ? { submissionsOpen: patch.submissionsOpen } : {}),
              ...(patch.galleryOpen !== undefined ? { galleryOpen: patch.galleryOpen } : {}),
              ...(patch.votingOpen !== undefined ? { votingOpen: patch.votingOpen } : {}),
              ...(patch.awards ? { awards: patch.awards } : {}),
            }
          : undefined;
      void act(() => patchState(patch), msg, opt);
    },
    [act],
  );

  const state = useMemo(() => {
    if (!snap) return null;
    const base = live && live.version >= snap.state.version ? live : snap.state;
    return pending.reduce((acc, item) => applyOptimistic(acc, item.patch), base);
  }, [snap, live, pending]);

  const viewSnap = useMemo(() => (snap && state ? { ...snap, state } : null), [snap, state]);
  const ceremonyGallery = useMemo(
    () => (viewSnap && state ? galleryFromOverview(toOverview(viewSnap), state) : null),
    [viewSnap, state],
  );

  if (signedIn === null) return null;
  if (!signedIn) return <Login onDone={() => setSignedIn(true)} />;
  if (!viewSnap || !state) return null;

  const blocked = viewSnap.registrations.filter((r) => r.blocked).length;
  const hidden = viewSnap.submissions.filter((s) => s.hidden).length;
  const tabs: { id: Tab; label: string; icon: IconName; count?: number }[] = [
    { id: "overview", label: "Overview", icon: "grid" },
    { id: "event", label: "Event control", icon: "bolt" },
    { id: "guide", label: "Speaker guide", icon: "pencil" },
    { id: "registrations", label: "Registrations", icon: "list", count: viewSnap.registrations.length },
    { id: "participants", label: "Participants", icon: "users", count: viewSnap.participants.length },
    { id: "artworks", label: "Artworks", icon: "gallery", count: viewSnap.submissions.length },
    { id: "votes", label: "Votes", icon: "heart", count: viewSnap.votes.length },
    { id: "settings", label: "Settings", icon: "gear" },
    { id: "data", label: "Data", icon: "database" },
    { id: "security", label: "Security", icon: "ban", count: viewSnap.security.bans.length || undefined },
    { id: "feedback", label: "Feedback", icon: "star", count: viewSnap.feedbackCount },
    { id: "activity", label: "Activity log", icon: "clock" },
  ];

  return (
    <div className={`admin-ui grid-bg flex min-h-dvh flex-col ${tab === "guide" ? "lg:h-dvh" : ""}`}>
      <header
        className={`flex flex-wrap items-center gap-3 border-b-4 border-ink bg-night-2 px-4 ${fullscreen ? "py-1" : "py-2"}`}
        style={{ paddingTop: fullscreen ? "0.25rem" : "max(0.5rem, env(safe-area-inset-top))" }}
      >
        <N7gdLogo className={fullscreen ? "w-[44px]" : "w-[64px]"} />
        <Wordmark size="sm" />
        <span className="badge !bg-magenta">
          <PixelIcon name="shield" size={12} /> Administrator
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {state.maintenance.on && <span className="badge !bg-sun">Maintenance ON</span>}
          <button
            type="button"
            className="btn btn-sm !bg-sun !text-ink"
            disabled={!ceremonyGallery}
            title="Launch full-screen Podium Ceremony animation"
            onClick={() => setCeremonyOpen(true)}
          >
            <PixelIcon name="star" size={14} /> Podium Ceremony
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            aria-pressed={fullscreen}
            onClick={toggleFullscreen}
            title={fullscreen ? "Exit fullscreen (Esc)" : "Fullscreen mode for projector"}
          >
            <PixelIcon name="fit" size={14} /> {fullscreen ? "Exit fullscreen" : "Fullscreen"}
          </button>
          <Link href="/organizer" target="_blank" className="btn btn-sm btn-ghost" title="Open the host panel (you are signed in as host too)">
            <PixelIcon name="star" size={14} /> Host panel
          </Link>
          <Link href="/projector" target="_blank" className="btn btn-sm btn-cyan" title="Open live room projector dashboard">
            <PixelIcon name="clock" size={14} /> Live screen
          </Link>
          <Link href="/gallery" target="_blank" className="btn btn-sm btn-ghost">
            <PixelIcon name="gallery" size={14} /> Gallery
          </Link>
          <Link href="/docs" target="_blank" className="btn btn-sm btn-ghost" title="Open Swagger API & navigation docs">
            <PixelIcon name="list" size={14} /> API docs
          </Link>
          <button
            type="button"
            className="btn btn-sm btn-ghost !px-2"
            title="Sign out"
            aria-label="Sign out"
            onClick={() => {
              void adminSignOut();
              setSignedIn(false);
              setSnap(null);
            }}
          >
            <PixelIcon name="logout" size={14} />
          </button>
        </div>
      </header>

      {!(fullscreen && tab === "guide") && (
        <nav
          className="flex shrink-0 flex-nowrap gap-2 overflow-x-auto border-b-[3px] border-ink bg-night-3/60 px-4 py-2 lg:flex-wrap lg:overflow-visible"
          aria-label="Admin sections"
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className="btn btn-sm btn-ghost shrink-0 whitespace-nowrap"
              aria-pressed={tab === t.id}
              onClick={() => setTab(t.id)}
            >
              <PixelIcon name={t.icon} size={14} /> {t.label}
              {t.count !== undefined && <span className="text-xs opacity-80">({t.count})</span>}
            </button>
          ))}
        </nav>
      )}

      <main className={`flex min-h-0 flex-1 flex-col ${fullscreen && tab === "guide" ? "p-2" : "p-4"}`}>
        {tab === "overview" && (
          <OverviewTab snap={viewSnap} blocked={blocked} hidden={hidden} act={act} goTo={setTab} />
        )}
        {tab === "event" && (
          <div className="space-y-6">
            <LiveControl state={state} run={run} />
            <Artworks overview={toOverview(viewSnap)} state={state} run={run} onLaunchPodium={() => setCeremonyOpen(true)} />
          </div>
        )}
        {tab === "guide" && <GuidePanel state={state} run={run} />}
        {tab === "registrations" && (
          <RegistrationsAdmin snap={viewSnap} act={act} ask={setConfirm} lastSyncedAt={lastSyncedAt} onRefresh={reload} />
        )}
        {tab === "participants" && (
          <ParticipantsAdmin snap={viewSnap} act={act} ask={setConfirm} lastSyncedAt={lastSyncedAt} onRefresh={reload} />
        )}
        {tab === "artworks" && <ArtworksAdmin snap={viewSnap} act={act} ask={setConfirm} run={run} />}
        {tab === "votes" && <VotesAdmin snap={viewSnap} act={act} ask={setConfirm} run={run} />}
        {tab === "settings" && <SettingsAdmin snap={viewSnap} act={act} ask={setConfirm} />}
        {tab === "data" && <DataAdmin snap={viewSnap} act={act} ask={setConfirm} />}
        {tab === "security" && <SecurityAdmin snap={viewSnap} act={act} ask={setConfirm} />}
        {tab === "feedback" && <FeedbackAdmin snap={viewSnap} act={act} ask={setConfirm} />}
        {tab === "activity" && <ActivityAdmin snap={viewSnap} act={act} ask={setConfirm} />}
      </main>

      {ceremonyOpen && ceremonyGallery && (
        <PodiumCeremony gallery={ceremonyGallery} onClose={() => setCeremonyOpen(false)} />
      )}
      <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}

function StatusRow({ label, on, detail }: { label: string; on: boolean; detail?: string }) {
  return (
    <li className="flex items-center gap-2 border-b-2 border-night-3 py-1.5 last:border-0">
      <span className={`h-3 w-3 shrink-0 border-2 border-ink ${on ? "bg-success" : "bg-[#4a4560]"}`} aria-hidden />
      <span className="flex-1">{label}</span>
      <span className={`font-pixel text-sm ${on ? "text-success" : "text-lilac"}`}>{detail ?? (on ? "ON" : "OFF")}</span>
    </li>
  );
}

function challengeLabel(s: EventState) {
  return s.challenge.status === "running" ? "Running" : s.challenge.status === "ended" ? "Ended" : "Not started";
}

function OverviewTab({
  snap,
  blocked,
  hidden,
  act,
  goTo,
}: {
  snap: AdminSnapshot;
  blocked: number;
  hidden: number;
  act: Act;
  goTo: (t: Tab) => void;
}) {
  const s = snap.state;
  const drafts = snap.participants.filter((p) => p.draft && p.draft.pixels > 0).length;
  const byCategory = CATEGORIES.map((c) => ({
    ...c,
    participants: snap.participants.filter((p) => p.category === c.id).length,
    artworks: snap.submissions.filter((x) => x.category === c.id).length,
    offered: s.categories.includes(c.id),
  }));
  const constraint = constraintInfo(s.constraint?.id);
  const leader = [...byCategory].sort((a, b) => b.participants - a.participants)[0];
  const top = leader && leader.participants > 0 ? leader.id : null;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        <Stat label="Registered" value={snap.registrations.length} />
        <Stat label="Checked in" value={snap.participants.length} />
        <Stat label="Online now" value={snap.online} />
        <Stat label="Drawing started" value={drafts} />
        <Stat label="Submitted" value={snap.submissions.length} />
        <Stat label="Votes cast" value={snap.votes.length} />
        <Stat label="Blocked" value={blocked} />
        <Stat label="Hidden artworks" value={hidden} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Event status" icon="bolt">
          <div className="flex flex-wrap items-center gap-2">
            <ChallengeTimer challenge={s.challenge} />
            <span className="text-sm text-lilac">
              Challenge: {challengeLabel(s)} · {s.challenge.durationMin} min
            </span>
          </div>
          <ul className="text-sm">
            <StatusRow label="Surprise constraint" on={!!constraint} detail={constraint?.name ?? "None"} />
            <StatusRow label="Submissions" on={s.submissionsOpen} />
            <StatusRow label="Gallery" on={s.galleryOpen} />
            <StatusRow label="Public vote" on={s.votingOpen} />
            <StatusRow label="Results revealed" on={s.awards.revealed} />
            <StatusRow label="Speaker guide" on={s.guide.active} />
          </ul>
          <button type="button" className="btn btn-sm btn-cyan w-full" onClick={() => goTo("event")}>
            <PixelIcon name="bolt" size={14} /> Open event control
          </button>
        </Card>

        <Card title="Platform" icon="shield">
          <Switch
            checked={s.registrationOpen}
            onChange={(v) => act(() => adminUpdatePlatform({ registrationOpen: v }), `Registration ${v ? "opened" : "closed"}`, { registrationOpen: v })}
            label="Registration desk"
            description="/register accepts new people"
          />
          <Switch
            checked={s.checkInOpen}
            onChange={(v) => act(() => adminUpdatePlatform({ checkInOpen: v }), `Check-in ${v ? "opened" : "closed"}`, { checkInOpen: v })}
            label="Check-in"
            description="Registered numbers can enter on /access"
          />
          <Switch
            checked={s.maintenance.on}
            onChange={(v) => act(() => adminUpdatePlatform({ maintenance: { on: v } }), `Maintenance ${v ? "ON" : "OFF"}`, { maintenance: { on: v } })}
            label="Maintenance mode"
            description="Pauses the studio and the gallery for participants"
          />
          <p className="text-sm text-lilac">
            Announcement:{" "}
            {s.announcement ? <strong className="text-cream">“{s.announcement.text}”</strong> : "none"} ·{" "}
            <button type="button" className="underline" onClick={() => goTo("settings")}>
              edit
            </button>
          </p>
        </Card>

        <Card title="Categories" icon="layers">
          <ul className="space-y-2 text-sm">
            {byCategory.map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <span className={`badge ${c.offered ? "!bg-success" : "!bg-[#4a4560] !text-cream"}`}>{c.offered ? "Offered" : "Off"}</span>
                <span className="flex-1 font-semibold">{c.name}</span>
                <span className="text-lilac">
                  {c.participants} people · {c.artworks} art
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-lilac">
            Not chosen yet: {snap.participants.filter((p) => !p.category).length} · Most chosen: {categoryName(top)}
          </p>
        </Card>
      </div>

      <Card title="Recent activity" icon="clock">
        {snap.audit.length === 0 ? (
          <p className="text-sm text-lilac">Nothing yet.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {snap.audit.slice(0, 12).map((a, i) => (
              <li key={`${a.at}-${i}`} className="flex gap-3">
                <span className="w-28 shrink-0 font-mono text-xs text-lilac">{fmtTime(a.at)}</span>
                <span className={`badge shrink-0 ${a.actor === "admin" ? "!bg-magenta" : a.actor === "host" ? "!bg-sun" : "!bg-cyan"}`}>{a.actor === "system" ? "public" : a.actor}</span>
                <span className="min-w-0 flex-1">{a.action}</span>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => goTo("activity")}>
          Full activity log
        </button>
      </Card>
    </div>
  );
}
