"use client";

import { useRef, useState } from "react";
import {
  adminAnnounce,
  adminClearLog,
  adminExport,
  adminImport,
  adminResetAll,
  adminResetEvent,
  adminResetVotes,
  adminSetOrganizerPin,
  adminSignOutHosts,
  adminUpdatePlatform,
  type AdminSnapshot,
  type AuditEntry,
} from "@/lib/api";
import { CATEGORIES } from "@/lib/catalog";
import type { CategoryId } from "@/lib/types";
import { Card } from "../organizer/organizer";
import { PixelIcon } from "../pixel-icon";
import { Switch } from "../ui";
import type { Act, AskConfirm } from "./admin";
import { downloadCsv, downloadText, fmtTime, SectionTitle } from "./shared";

// =========================================================== settings

export function SettingsAdmin({ snap, act, ask }: { snap: AdminSnapshot; act: Act; ask: AskConfirm }) {
  const s = snap.state;
  const [announcement, setAnnouncement] = useState("");
  const [maintenanceMsg, setMaintenanceMsg] = useState(s.maintenance.message);
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);

  const toggleCategory = (id: CategoryId, on: boolean) => {
    const next = on ? [...s.categories, id] : s.categories.filter((c) => c !== id);
    act(() => adminUpdatePlatform({ categories: next }), on ? "Category offered" : "Category removed");
  };

  return (
    <div className="space-y-4">
      <SectionTitle icon="gear" title="Platform settings" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Access" icon="lock">
          <Switch
            checked={s.registrationOpen}
            onChange={(v) => act(() => adminUpdatePlatform({ registrationOpen: v }), `Registration ${v ? "opened" : "closed"}`)}
            label="Registration desk (/register)"
            description="New people can register."
          />
          <Switch
            checked={s.checkInOpen}
            onChange={(v) => act(() => adminUpdatePlatform({ checkInOpen: v }), `Check-in ${v ? "opened" : "closed"}`)}
            label="Check-in (/access)"
            description="Registered phone numbers can enter. People already inside stay signed in."
          />
        </Card>

        <Card title="Announcement" icon="megaphone">
          <p className="text-sm text-lilac">Shown as a banner at the top of every participant&apos;s studio.</p>
          {s.announcement ? (
            <div className="border-[3px] border-ink bg-sun px-3 py-2 text-sm font-semibold text-ink">
              “{s.announcement.text}” <span className="font-normal">· sent {fmtTime(s.announcement.at)}</span>
            </div>
          ) : (
            <p className="text-sm">No announcement right now.</p>
          )}
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (announcement.trim() && act(() => adminAnnounce(announcement), "Announcement sent")) setAnnouncement("");
            }}
          >
            <label htmlFor="announce" className="sr-only">
              Announcement
            </label>
            <textarea
              id="announce"
              className="input min-h-20"
              maxLength={240}
              placeholder="e.g. 10 minutes left! Don't forget to submit."
              value={announcement}
              onChange={(e) => setAnnouncement(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn btn-sm btn-primary" disabled={!announcement.trim()}>
                <PixelIcon name="send" size={14} /> Send
              </button>
              <button type="button" className="btn btn-sm btn-ghost" disabled={!s.announcement} onClick={() => act(() => adminAnnounce(null), "Announcement cleared")}>
                <PixelIcon name="close" size={14} /> Clear
              </button>
              <span className="ml-auto self-center text-xs text-lilac">{announcement.length}/240</span>
            </div>
          </form>
        </Card>

        <Card title="Maintenance mode" icon="pause">
          <Switch
            checked={s.maintenance.on}
            onChange={(v) => act(() => adminUpdatePlatform({ maintenance: { on: v } }), `Maintenance ${v ? "ON" : "OFF"}`)}
            label="Pause the platform"
            description="Participants see the message below instead of the studio and gallery; check-in, submissions and votes are refused. Work in progress is kept."
          />
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              act(() => adminUpdatePlatform({ maintenance: { message: maintenanceMsg.trim().slice(0, 240) } }), "Maintenance message saved");
            }}
          >
            <label htmlFor="maint-msg" className="label text-sm">
              Message
            </label>
            <textarea id="maint-msg" className="input min-h-16" maxLength={240} value={maintenanceMsg} onChange={(e) => setMaintenanceMsg(e.target.value)} />
            <button type="submit" className="btn btn-sm" disabled={!maintenanceMsg.trim() || maintenanceMsg.trim() === s.maintenance.message}>
              Save message
            </button>
          </form>
        </Card>

        <Card title="Categories offered" icon="layers">
          <p className="text-sm text-lilac">Participants can only pick (or switch to) the categories offered. Keep at least one.</p>
          <div className="space-y-2">
            {CATEGORIES.map((c) => {
              const on = s.categories.includes(c.id);
              return (
                <Switch
                  key={c.id}
                  checked={on}
                  onChange={(v) => toggleCategory(c.id, v)}
                  label={c.name}
                  description={c.examples}
                />
              );
            })}
          </div>
        </Card>

        <Card title="Host access" icon="star" className="lg:col-span-2">
          <p className="text-sm text-lilac">
            Hosts (organizers and speakers) sign in on <strong className="text-cream">/organizer</strong> with this PIN. You have every host power from this dashboard too.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm">Current host PIN:</span>
            <span className="badge font-mono text-base">{showPin ? snap.organizerPin : "•".repeat(snap.organizerPin.length)}</span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowPin((v) => !v)} aria-pressed={showPin}>
              <PixelIcon name={showPin ? "eyeOff" : "eye"} size={14} /> {showPin ? "Hide" : "Show"}
            </button>
          </div>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (act(() => adminSetOrganizerPin(pin.trim()), "Host PIN changed")) setPin("");
            }}
          >
            <div>
              <label htmlFor="new-pin" className="label text-sm">
                New host PIN (4–10 digits)
              </label>
              <input
                id="new-pin"
                className="input w-48 font-mono"
                inputMode="numeric"
                autoComplete="off"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 10))}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={pin.length < 4}>
              Change PIN
            </button>
            <button
              type="button"
              className="btn btn-danger ml-auto"
              onClick={() =>
                ask({
                  title: "Sign out every host?",
                  danger: true,
                  confirmLabel: "Sign out hosts",
                  message: "Every open host panel is signed out and needs the PIN again. Your administrator session is not affected.",
                  onConfirm: () => act(adminSignOutHosts, "All hosts signed out"),
                })
              }
            >
              <PixelIcon name="logout" size={14} /> Sign out all hosts
            </button>
          </form>
          <p className="text-xs text-lilac">Changing the PIN doesn&apos;t sign out hosts already signed in; use “Sign out all hosts” for that.</p>
        </Card>
      </div>
    </div>
  );
}

// =========================================================== data

export function DataAdmin({ snap, act, ask }: { snap: AdminSnapshot; act: Act; ask: AskConfirm }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const counts = [
    ["Registrations", snap.registrations.length],
    ["Participants", snap.participants.length],
    ["Drawings", snap.participants.filter((p) => p.draft).length],
    ["Artworks", snap.submissions.length],
    ["Votes", snap.votes.length],
    ["Log entries", snap.audit.length],
  ] as const;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    const text = await file.text();
    if (fileRef.current) fileRef.current.value = "";
    ask({
      title: "Restore this backup?",
      danger: true,
      confirmLabel: "Restore",
      message: (
        <>
          Everything currently stored is replaced by <strong>{file.name}</strong>. Export a backup first if you might need the current data.
        </>
      ),
      onConfirm: () => {
        if (!act(() => adminImport(text), "Backup restored")) setImportError("This file could not be restored. Is it a Pixel Lab backup?");
      },
    });
  };

  return (
    <div className="space-y-4">
      <SectionTitle icon="database" title="Data" />
      <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
        {counts.map(([label, n]) => (
          <div key={label} className="panel-dark px-3 py-2">
            <div className="font-pixel text-2xl font-bold text-cyan">{n}</div>
            <div className="text-xs text-lilac">{label}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Backup" icon="download">
          <p className="text-sm text-lilac">A full copy of the platform (people, drawings, artworks, votes, settings, log) as a JSON file.</p>
          <button
            type="button"
            className="btn btn-cyan w-full"
            onClick={() =>
              act(() => downloadText(adminExport(), `pixel-lab-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`, "application/json"), "Backup downloaded")
            }
          >
            <PixelIcon name="download" size={16} /> Download backup
          </button>
          <div>
            <label htmlFor="import-file" className="label text-sm">
              Restore a backup
            </label>
            <input
              ref={fileRef}
              id="import-file"
              type="file"
              accept="application/json,.json"
              className="block w-full text-sm file:mr-3 file:border-[3px] file:border-ink file:bg-cream file:px-3 file:py-1.5 file:font-semibold file:text-ink"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
            {importError && (
              <p className="mt-1 text-sm font-semibold text-danger" role="alert">
                {importError}
              </p>
            )}
          </div>
        </Card>

        <Card title="Danger zone" icon="trash">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1 text-sm">
                <strong>Reset the event</strong>: timer, constraint, submissions / gallery / vote switches, speaker guide and awards. People, drawings and artworks are kept.
              </p>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() =>
                  ask({
                    title: "Reset the event state?",
                    danger: true,
                    confirmLabel: "Reset event",
                    message: "The challenge goes back to “not started”, the constraint is cleared and every switch is closed. People and artworks are kept.",
                    onConfirm: () => act(adminResetEvent, "Event state reset"),
                  })
                }
              >
                Reset event
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1 text-sm">
                <strong>Reset votes</strong>: deletes the {snap.votes.length} vote{snap.votes.length === 1 ? "" : "s"} cast.
              </p>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={!snap.votes.length}
                onClick={() =>
                  ask({
                    title: "Reset every vote?",
                    danger: true,
                    confirmLabel: "Reset votes",
                    message: "All votes are deleted.",
                    onConfirm: () => act(adminResetVotes, "All votes reset"),
                  })
                }
              >
                Reset votes
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-3 border-t-2 border-night-3 pt-3">
              <p className="min-w-0 flex-1 text-sm">
                <strong className="text-danger">Wipe everything</strong>: registrations, participants, drawings, artworks, votes, settings (host PIN back to default) and log.
              </p>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() =>
                  ask({
                    title: "Wipe the whole platform?",
                    danger: true,
                    confirmLabel: "Wipe everything",
                    typeToConfirm: "RESET",
                    message: "Every piece of data is permanently deleted. Download a backup first if you might need it.",
                    onConfirm: () => act(adminResetAll, "Platform wiped"),
                  })
                }
              >
                Wipe everything
              </button>
            </div>
          </div>
        </Card>
      </div>
      <p className="text-xs text-lilac">
        Prototype note: until the backend is connected, this data lives in this browser only (localStorage).
      </p>
    </div>
  );
}

// =========================================================== activity log

type ActorFilter = "all" | AuditEntry["actor"];

export function ActivityAdmin({ snap, act, ask }: { snap: AdminSnapshot; act: Act; ask: AskConfirm }) {
  const [actor, setActor] = useState<ActorFilter>("all");
  const [q, setQ] = useState("");
  const list = snap.audit.filter((a) => (actor === "all" || a.actor === actor) && (!q || a.action.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="space-y-4">
      <SectionTitle icon="clock" title="Activity log">
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          disabled={!snap.audit.length}
          onClick={() => downloadCsv([["Time", "By", "Action"], ...snap.audit.map((a) => [new Date(a.at).toLocaleString(), a.actor, a.action])], "pixel-lab-activity.csv")}
        >
          <PixelIcon name="download" size={14} /> CSV
        </button>
        <button
          type="button"
          className="btn btn-sm btn-danger"
          disabled={!snap.audit.length}
          onClick={() =>
            ask({
              title: "Clear the activity log?",
              danger: true,
              confirmLabel: "Clear log",
              message: "Every entry is deleted.",
              onConfirm: () => act(adminClearLog, "Activity log cleared"),
            })
          }
        >
          <PixelIcon name="trash" size={14} /> Clear
        </button>
      </SectionTitle>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[14rem] flex-1">
          <label htmlFor="log-search" className="sr-only">
            Search the log
          </label>
          <input id="log-search" type="search" className="input !min-h-10 !py-1.5" placeholder="Search the log…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by author">
          {(["all", "admin", "host", "system"] as const).map((a) => (
            <button key={a} type="button" className="btn btn-sm btn-ghost !min-h-10" aria-pressed={actor === a} onClick={() => setActor(a)}>
              {a === "all" ? "All" : a === "admin" ? "Admin" : a === "host" ? "Hosts" : "Public (desk, participants)"}
            </button>
          ))}
        </div>
      </div>
      {list.length === 0 ? (
        <p className="panel-dark p-6 text-center">No entries.</p>
      ) : (
        <ul className="panel-dark divide-y-2 divide-night-3 text-sm">
          {list.map((a, i) => (
            <li key={`${a.at}-${i}`} className="flex gap-3 px-3 py-2">
              <span className="w-32 shrink-0 font-mono text-xs text-lilac">{fmtTime(a.at)}</span>
              <span className={`badge shrink-0 ${a.actor === "admin" ? "!bg-magenta" : a.actor === "host" ? "!bg-sun" : "!bg-cyan"}`}>{a.actor === "system" ? "public" : a.actor}</span>
              <span className="min-w-0 flex-1">{a.action}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-lilac">The last 400 actions are kept.</p>
    </div>
  );
}
