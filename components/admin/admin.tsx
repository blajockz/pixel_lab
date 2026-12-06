"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ApiError,
  adminSignIn,
  adminSignOut,
  adminUpdatePlatform,
  getAdminSnapshot,
  isAdminSignedIn,
  patchState,
  subscribeData,
  type AdminSnapshot,
  type Overview,
  type StatePatch,
} from "@/lib/api";
import { CATEGORIES, categoryName, constraintInfo } from "@/lib/catalog";
import type { EventState } from "@/lib/types";
import { N7gdLogo } from "../n7gd-logo";
import { Artworks, Card, LiveControl, Stat } from "../organizer/organizer";
import { GuidePanel } from "../organizer/guide-panel";
import { PixelIcon, type IconName } from "../pixel-icon";
import { SceneShell, Wordmark } from "../scene-shell";
import { ChallengeTimer, Switch, Toast } from "../ui";
import { ArtworksAdmin, VotesAdmin } from "./content";
import { ParticipantsAdmin, RegistrationsAdmin } from "./people";
import { ActivityAdmin, DataAdmin, SettingsAdmin } from "./settings";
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

export type Act = (fn: () => unknown, msg?: string) => boolean;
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
    })),
  };
}

/**
 * Administrator dashboard: full control over the platform — people, artworks,
 * votes, settings, data — plus every host (organizer / speaker) power.
 */
export function Admin() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState<Tab>("overview");
  const [toast, setToast] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  useEffect(() => {
    // Read once on mount: the flag lives in browser storage.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSignedIn(isAdminSignedIn());
  }, []);

  // Refresh on every data change (any tab of this browser) and every few
  // seconds for the "online" presence.
  useEffect(() => {
    if (!signedIn) return;
    const bumpTick = () => setTick((t) => t + 1);
    const off = subscribeData(bumpTick);
    const id = setInterval(bumpTick, 3000);
    return () => {
      off();
      clearInterval(id);
    };
  }, [signedIn]);

  const snap = useMemo(() => {
    void tick;
    if (!signedIn) return null;
    try {
      return getAdminSnapshot();
    } catch {
      return null;
    }
  }, [signedIn, tick]);

  const act = useCallback<Act>((fn, msg) => {
    try {
      fn();
      if (msg) setToast(msg);
      setTick((t) => t + 1);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setSignedIn(false);
      setToast(err instanceof Error ? err.message : "Action failed.");
      return false;
    }
  }, []);

  const run = useCallback(
    (patch: StatePatch, msg?: string) => {
      act(() => patchState(patch), msg);
    },
    [act],
  );

  if (signedIn === null) return null;
  if (!signedIn || !snap) {
    return (
      <Login
        onDone={() => {
          setSignedIn(true);
          setTick((t) => t + 1);
        }}
      />
    );
  }

  const state = snap.state;
  const blocked = snap.registrations.filter((r) => r.blocked).length;
  const hidden = snap.submissions.filter((s) => s.hidden).length;
  const tabs: { id: Tab; label: string; icon: IconName; count?: number }[] = [
    { id: "overview", label: "Overview", icon: "grid" },
    { id: "event", label: "Event control", icon: "bolt" },
    { id: "guide", label: "Speaker guide", icon: "pencil" },
    { id: "registrations", label: "Registrations", icon: "list", count: snap.registrations.length },
    { id: "participants", label: "Participants", icon: "users", count: snap.participants.length },
    { id: "artworks", label: "Artworks", icon: "gallery", count: snap.submissions.length },
    { id: "votes", label: "Votes", icon: "heart", count: snap.votes.length },
    { id: "settings", label: "Settings", icon: "gear" },
    { id: "data", label: "Data", icon: "database" },
    { id: "activity", label: "Activity log", icon: "clock" },
  ];

  return (
    <div className={`grid-bg flex min-h-dvh flex-col ${tab === "guide" ? "lg:h-dvh" : ""}`}>
      <header className="flex flex-wrap items-center gap-3 border-b-4 border-ink bg-night-2 px-4 py-2">
        <N7gdLogo className="w-[64px]" />
        <Wordmark size="sm" />
        <span className="badge !bg-magenta">
          <PixelIcon name="shield" size={12} /> Administrator
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {state.maintenance.on && <span className="badge !bg-sun">Maintenance ON</span>}
          <Link href="/organizer" target="_blank" className="btn btn-sm btn-ghost" title="Open the host panel (you are signed in as host too)">
            <PixelIcon name="star" size={14} /> Host panel
          </Link>
          <Link href="/gallery" target="_blank" className="btn btn-sm btn-ghost">
            <PixelIcon name="gallery" size={14} /> Gallery
          </Link>
          <button
            type="button"
            className="btn btn-sm btn-ghost !px-2"
            title="Sign out"
            aria-label="Sign out"
            onClick={() => {
              adminSignOut();
              setSignedIn(false);
            }}
          >
            <PixelIcon name="logout" size={14} />
          </button>
        </div>
      </header>

      <nav className="flex shrink-0 flex-wrap gap-2 border-b-[3px] border-ink bg-night-3/60 px-4 py-2" aria-label="Admin sections">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className="btn btn-sm btn-ghost"
            aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
          >
            <PixelIcon name={t.icon} size={14} /> {t.label}
            {t.count !== undefined && <span className="text-xs opacity-80">({t.count})</span>}
          </button>
        ))}
      </nav>

      <main className="flex min-h-0 flex-1 flex-col p-4">
        {tab === "overview" && (
          <OverviewTab snap={snap} blocked={blocked} hidden={hidden} act={act} goTo={setTab} />
        )}
        {tab === "event" && (
          <div className="space-y-6">
            <LiveControl state={state} run={run} />
            <Artworks overview={toOverview(snap)} state={state} run={run} />
          </div>
        )}
        {tab === "guide" && <GuidePanel state={state} run={run} />}
        {tab === "registrations" && <RegistrationsAdmin snap={snap} act={act} ask={setConfirm} />}
        {tab === "participants" && <ParticipantsAdmin snap={snap} act={act} ask={setConfirm} />}
        {tab === "artworks" && <ArtworksAdmin snap={snap} act={act} ask={setConfirm} run={run} />}
        {tab === "votes" && <VotesAdmin snap={snap} act={act} ask={setConfirm} run={run} />}
        {tab === "settings" && <SettingsAdmin snap={snap} act={act} ask={setConfirm} />}
        {tab === "data" && <DataAdmin snap={snap} act={act} ask={setConfirm} />}
        {tab === "activity" && <ActivityAdmin snap={snap} act={act} ask={setConfirm} />}
      </main>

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
            onChange={(v) => act(() => adminUpdatePlatform({ registrationOpen: v }), `Registration ${v ? "opened" : "closed"}`)}
            label="Registration desk"
            description="/register accepts new people"
          />
          <Switch
            checked={s.checkInOpen}
            onChange={(v) => act(() => adminUpdatePlatform({ checkInOpen: v }), `Check-in ${v ? "opened" : "closed"}`)}
            label="Check-in"
            description="Registered numbers can enter on /access"
          />
          <Switch
            checked={s.maintenance.on}
            onChange={(v) => act(() => adminUpdatePlatform({ maintenance: { on: v } }), `Maintenance ${v ? "ON" : "OFF"}`)}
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
