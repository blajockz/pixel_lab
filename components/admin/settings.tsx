"use client";

import { useRef, useState } from "react";
import {
  adminAnnounce,
  adminBanUser,
  adminClearLog,
  adminExport,
  adminImport,
  adminResetAll,
  adminResetEvent,
  adminResetVotes,
  adminSetAdminPin,
  adminSetOrganizerPin,
  adminSignOutHosts,
  adminUnbanIp,
  adminUnbanUser,
  adminUpdatePlatform,
  type AdminSnapshot,
  type AuditEntry,
  type BanUserResult,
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
  const [currentAdminPin, setCurrentAdminPin] = useState("");
  const [newAdminPin, setNewAdminPin] = useState("");

  const toggleCategory = (id: CategoryId, on: boolean) => {
    const next = on ? [...s.categories, id] : s.categories.filter((c) => c !== id);
    act(() => adminUpdatePlatform({ categories: next }), on ? "Category offered" : "Category removed", next.length ? { categories: next } : undefined);
  };

  return (
    <div className="space-y-4">
      <SectionTitle icon="gear" title="Platform settings" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Access" icon="lock">
          <Switch
            checked={s.registrationOpen}
            onChange={(v) => act(() => adminUpdatePlatform({ registrationOpen: v }), `Registration ${v ? "opened" : "closed"}`, { registrationOpen: v })}
            label="Registration desk (/register)"
            description="New people can register."
          />
          <Switch
            checked={s.checkInOpen}
            onChange={(v) => act(() => adminUpdatePlatform({ checkInOpen: v }), `Check-in ${v ? "opened" : "closed"}`, { checkInOpen: v })}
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
            onSubmit={async (e) => {
              e.preventDefault();
              if (announcement.trim() && (await act(() => adminAnnounce(announcement), "Announcement sent"))) setAnnouncement("");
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
            onChange={(v) => act(() => adminUpdatePlatform({ maintenance: { on: v } }), `Maintenance ${v ? "ON" : "OFF"}`, { maintenance: { on: v } })}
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
          <p className="text-sm">
            The PIN is stored as a one-way hash: it can be replaced, not displayed.{" "}
            <span className="text-lilac">
              {snap.security.hostSessions} host session{snap.security.hostSessions === 1 ? "" : "s"} open.
            </span>
          </p>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await act(() => adminSetOrganizerPin(pin.trim()), "Host PIN changed")) setPin("");
            }}
          >
            <div>
              <label htmlFor="new-pin" className="label text-sm">
                New host PIN (6–12 digits)
              </label>
              <input
                id="new-pin"
                className="input w-48 font-mono"
                inputMode="numeric"
                autoComplete="off"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 12))}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={pin.length < 6}>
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

        <Card title="Administrator PIN" icon="shield" className="lg:col-span-2">
          <p className="text-sm text-lilac">
            Rotate the administrator PIN before going live: the factory PINs are public and refused online. Changing it signs out any other administrator sessions.
          </p>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await act(() => adminSetAdminPin(currentAdminPin.trim(), newAdminPin.trim()), "Administrator PIN changed")) {
                setCurrentAdminPin("");
                setNewAdminPin("");
              }
            }}
          >
            <div>
              <label htmlFor="cur-admin-pin" className="label text-sm">
                Current admin PIN
              </label>
              <input
                id="cur-admin-pin"
                type="password"
                className="input w-44 font-mono"
                inputMode="numeric"
                autoComplete="current-password"
                value={currentAdminPin}
                onChange={(e) => setCurrentAdminPin(e.target.value.replace(/\D/g, "").slice(0, 12))}
              />
            </div>
            <div>
              <label htmlFor="new-admin-pin" className="label text-sm">
                New admin PIN (8–12 digits)
              </label>
              <input
                id="new-admin-pin"
                type="password"
                className="input w-44 font-mono"
                inputMode="numeric"
                autoComplete="new-password"
                value={newAdminPin}
                onChange={(e) => setNewAdminPin(e.target.value.replace(/\D/g, "").slice(0, 12))}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={currentAdminPin.length < 4 || newAdminPin.length < 8}>
              Change admin PIN
            </button>
          </form>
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
      onConfirm: async () => {
        if (!(await act(() => adminImport(text), "Backup restored"))) setImportError("This file could not be restored. Is it a Pixel Lab backup?");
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
              act(async () => downloadText(await adminExport(), `pixel-lab-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`, "application/json"), "Backup downloaded")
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
                <strong className="text-danger">Wipe everything</strong>: registrations, participants, drawings, artworks, votes, settings and log (team PINs are kept; hosts are signed out).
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
        Stored in the Pixel Lab database. Final artworks are also saved as PNG files in private storage.
      </p>
    </div>
  );
}

// =========================================================== security

/** What happened to the banned person's network (their account is always blocked). */
const NETWORK_OUTCOME: Record<BanUserResult["network"], (others: number) => string> = {
  banned: () => "account blocked and their network banned.",
  shared: (n) => `account blocked. Their network was not banned: ${n} other participant${n > 1 ? "s" : ""} use it, probably the venue Wi-Fi.`,
  own: () => "account blocked. Their network was not banned: it is your own connection.",
  none: () => "account blocked. No check-in of theirs is on record (e.g. since a backup restore), so no network was banned.",
  exempt: () => "account blocked. Their network is on the exempt list, so it was not banned.",
  unknown: () => "account blocked. Networks are unknown on this server (TRUST_PROXY is not set), so none was banned.",
};

const DURATIONS = [
  { min: 15, label: "15 minutes" },
  { min: 60, label: "1 hour" },
  { min: 240, label: "4 hours" },
  { min: 1440, label: "1 day" },
  { min: 10080, label: "1 week" },
];

const EVENT_LABELS: Record<string, string> = {
  "rate-limited": "Rate limited",
  "session-paused": "Noisy session paused",
  "ip-banned": "IP banned",
  lockout: "Locked out (too many failures)",
  "pin-failed": "Wrong team PIN",
  "pin-flood": "Repeated wrong team PINs",
  "blocked-checkin": "Blocked person tried to check in",
  "csrf-blocked": "Cross-site request blocked",
  "bot-honeypot": "Bot caught (registration)",
};

export function SecurityAdmin({ snap, act, ask }: { snap: AdminSnapshot; act: Act; ask: AskConfirm }) {
  const { bans, events } = snap.security;
  const [who, setWho] = useState("");
  const [minutes, setMinutes] = useState(60);
  const [reason, setReason] = useState("");
  const [kind, setKind] = useState("all");
  const [notice, setNotice] = useState<string | null>(null);
  const kinds = [...new Set(events.map((e) => e.kind))].sort();
  const list = events.filter((e) => kind === "all" || e.kind === kind);
  const name = (p: AdminSnapshot["participants"][number]) => p.pseudonym ?? `#${p.sessionCode}`;
  const banOptions = snap.participants.filter((p) => !p.blocked).sort((a, b) => name(a).localeCompare(name(b)));
  const banned = snap.participants.filter((p) => p.blocked);
  const networkBanOf = (participantId: string) => bans.find((b) => b.participant?.id === participantId);
  // Automatic bans (and bans of people who were deleted since).
  const networkBans = bans.filter((b) => !b.participant || !banned.some((p) => p.id === b.participant!.id));
  const target = banOptions.find((p) => p.id === who);

  const ban = () => {
    if (!target) return;
    const label = name(target);
    ask({
      title: `Ban ${label}?`,
      danger: true,
      confirmLabel: "Ban",
      message: (
        <>
          <strong>{label}</strong> ({target.fullName}) is signed out and can&apos;t check in again until you unban them. Their
          network is banned for {DURATIONS.find((d) => d.min === minutes)?.label ?? `${minutes} min`} too, unless other
          participants use it (the venue Wi-Fi is shared by the whole room).
        </>
      ),
      onConfirm: async () => {
        let result: BanUserResult | null = null;
        const ok = await act(async () => {
          result = await adminBanUser(target.id, minutes, reason.trim() || undefined);
        });
        if (!ok || !result) return;
        const r: BanUserResult = result;
        setWho("");
        setReason("");
        setNotice(`${r.participant} is banned: ${NETWORK_OUTCOME[r.network](r.sharedWith)}`);
      },
    });
  };

  return (
    <div className="space-y-4">
      <SectionTitle icon="ban" title="Security">
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          disabled={!events.length}
          onClick={() =>
            downloadCsv(
              [["Time", "Kind", "Participants on this network", "IP", "Detail"], ...events.map((e) => [new Date(e.at).toLocaleString(), e.kind, e.people.join(" "), e.ip ?? "", e.detail ?? ""])],
              "pixel-lab-security.csv",
            )
          }
        >
          <PixelIcon name="download" size={14} /> CSV
        </button>
      </SectionTitle>
      <p className="text-sm text-lilac">
        Every request is rate limited. Ban someone by their username: they are signed out, can&apos;t check in again, and
        the network they used is banned too when nobody else uses it. The venue&apos;s Wi-Fi is one address shared by the
        whole room, so it is never banned because of one person. Networks that keep abusing the registration, check-in or
        PIN forms are banned for a while automatically.
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Ban a participant" icon="shield">
          {banOptions.length === 0 ? (
            <p className="text-sm">No participant to ban.</p>
          ) : (
            <form
              className="grid gap-2 sm:grid-cols-[1fr_9rem]"
              onSubmit={(e) => {
                e.preventDefault();
                ban();
              }}
            >
              <div>
                <label htmlFor="ban-user" className="label text-sm">
                  Username
                </label>
                <select id="ban-user" className="input" value={who} onChange={(e) => setWho(e.target.value)}>
                  <option value="">Choose a participant…</option>
                  {banOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {name(p)} · {p.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ban-min" className="label text-sm">
                  Network ban
                </label>
                <select id="ban-min" className="input" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                  {DURATIONS.map((d) => (
                    <option key={d.min} value={d.min}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="ban-reason" className="label text-sm">
                  Reason (optional)
                </label>
                <input id="ban-reason" className="input" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
              </div>
              <button type="submit" className="btn btn-danger sm:col-span-2" disabled={!target}>
                <PixelIcon name="ban" size={14} /> Ban {target ? name(target) : ""}
              </button>
            </form>
          )}
          {notice && (
            <p className="border-2 border-ink bg-night-3 p-2 text-sm" role="status">
              {notice}
            </p>
          )}
        </Card>

        <Card title={`Banned (${banned.length + networkBans.length})`} icon="ban">
          {banned.length + networkBans.length === 0 ? (
            <p className="text-sm">Nobody is banned.</p>
          ) : (
            <ul className="divide-y-2 divide-night-3 text-sm">
              {banned.map((p) => {
                const net = networkBanOf(p.id);
                return (
                  <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
                    <PixelIcon name="user" size={14} />
                    <span className="font-semibold">{name(p)}</span>
                    <span className="text-lilac">{p.fullName}</span>
                    <span className={`badge ${net ? "!bg-magenta" : "!bg-sun"}`}>{net ? `account + network until ${fmtTime(net.bannedUntil)}` : "account"}</span>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost ml-auto"
                      onClick={() => act(() => adminUnbanUser(p.id), `${name(p)} unbanned`)}
                    >
                      <PixelIcon name="unlock" size={14} /> Unban
                    </button>
                  </li>
                );
              })}
              {networkBans.map((b) => (
                <li key={b.ip} className="flex flex-wrap items-center gap-2 py-2">
                  <PixelIcon name="users" size={14} />
                  <span className="font-semibold">
                    {b.participant ? `Network of ${b.participant.label}` : b.people.length ? `Network of ${b.people.join(", ")}` : "Unknown network"}
                  </span>
                  <span className={`badge ${b.createdBy === "admin" ? "!bg-magenta" : "!bg-sun"}`}>{b.createdBy === "admin" ? "manual" : "automatic"}</span>
                  <span className="min-w-0 flex-1 truncate text-lilac" title={`${b.reason} · IP ${b.ip}`}>
                    {b.reason}
                  </span>
                  <span className="text-xs text-lilac">until {fmtTime(b.bannedUntil)}</span>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => act(() => adminUnbanIp(b.ip), "Network unbanned")}>
                    <PixelIcon name="unlock" size={14} /> Unban
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by kind">
        {["all", ...kinds].map((k) => (
          <button key={k} type="button" className="btn btn-sm btn-ghost !min-h-10" aria-pressed={kind === k} onClick={() => setKind(k)}>
            {k === "all" ? "All" : (EVENT_LABELS[k] ?? k)}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="panel-dark p-6 text-center">No security events.</p>
      ) : (
        <ul className="panel-dark divide-y-2 divide-night-3 text-sm">
          {list.map((e) => (
            <li key={e.id} className="flex flex-wrap gap-3 px-3 py-2">
              <span className="w-32 shrink-0 font-mono text-xs text-lilac">{fmtTime(e.at)}</span>
              <span className="badge shrink-0">{EVENT_LABELS[e.kind] ?? e.kind}</span>
              <span className="w-40 shrink-0 truncate text-xs" title={e.ip ? `IP ${e.ip}` : undefined}>
                {e.people.length ? e.people.join(", ") : <span className="text-lilac">{e.ip ? "Not a participant" : "—"}</span>}
              </span>
              <span className="min-w-0 flex-1 break-words text-lilac">{e.detail}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-lilac">The latest security events are shown; older ones are pruned automatically.</p>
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
