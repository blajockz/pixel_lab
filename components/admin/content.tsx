"use client";

import Link from "next/link";
import { useState } from "react";
import {
  adminDeleteSubmission,
  adminDeleteVote,
  adminResetVotes,
  adminUpdateSubmission,
  type AdminSnapshot,
  type AdminSubmission,
  type StatePatch,
} from "@/lib/api";
import { CATEGORIES, categoryName, constraintInfo } from "@/lib/catalog";
import type { CategoryId } from "@/lib/types";
import { Artwork } from "../artwork";
import { Card } from "../organizer/organizer";
import { PixelIcon } from "../pixel-icon";
import { Modal, Switch } from "../ui";
import type { Act, AskConfirm } from "./admin";
import { downloadCsv, downloadPng, fmtTime, RowButton, SectionTitle } from "./shared";

const pngName = (s: AdminSubmission) => `${String(s.number).padStart(2, "0")}-${s.pseudonym}-${s.title}`;

/** Submissions ranked by votes (ties share the place), hidden ones excluded. */
function ranking(snap: AdminSnapshot) {
  return snap.submissions.filter((s) => !s.hidden).sort((a, b) => b.votes - a.votes || a.number - b.number);
}

function exportResults(snap: AdminSnapshot) {
  const a = snap.state.awards;
  const visible = snap.submissions.filter((s) => !s.hidden);
  const topVotes = Math.max(0, ...visible.map((s) => s.votes));
  const publicWinners = new Set(topVotes > 0 ? visible.filter((s) => s.votes === topVotes).map((s) => s.id) : []);
  downloadCsv(
    [
      ["#", "Title", "Pseudonym", "Full name", "Category", "Constraint", "Votes", "Awards", "Hidden", "Submitted at"],
      ...snap.submissions.map((s) => [
        s.number,
        s.title,
        s.pseudonym,
        s.fullName,
        categoryName(s.category),
        constraintInfo(s.constraintId)?.name ?? "",
        s.votes,
        [
          a.bestPixelArt === s.id && "Best pixel art",
          a.mostCreative === s.id && "Most creative",
          publicWinners.has(s.id) && "Public prize",
        ]
          .filter(Boolean)
          .join(" + "),
        s.hidden ? "yes" : "no",
        new Date(s.submittedAt).toLocaleString(),
      ]),
    ],
    "pixel-lab-results.csv",
  );
}

// =========================================================== artworks

function EditArtwork({ s, onClose, act }: { s: AdminSubmission | null; onClose: () => void; act: Act }) {
  return (
    <Modal open={!!s} onClose={onClose} title={s ? `Edit artwork #${s.number}` : ""} icon="rename">
      {s && <EditArtworkForm key={s.id} s={s} onClose={onClose} act={act} />}
    </Modal>
  );
}

function EditArtworkForm({ s, onClose, act }: { s: AdminSubmission; onClose: () => void; act: Act }) {
  const [title, setTitle] = useState(s.title);
  const [category, setCategory] = useState<CategoryId>(s.category);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (title.replace(/\s+/g, " ").trim().length < 2) {
          setError("A title needs at least 2 characters.");
          return;
        }
        if (await act(() => adminUpdateSubmission(s.id, { title, category }), "Artwork updated")) onClose();
      }}
    >
      <div className="mx-auto w-40">
        <Artwork doc={s.doc} label={s.title} />
      </div>
      <div>
        <label htmlFor="adm-title" className="label">
          Title
        </label>
        <input
          id="adm-title"
          className="input"
          maxLength={40}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setError(null);
          }}
          aria-invalid={!!error}
          aria-describedby={error ? "adm-title-err" : undefined}
          autoFocus
        />
        {error && (
          <p id="adm-title-err" className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div>
        <label htmlFor="adm-art-cat" className="label">
          Category
        </label>
        <select id="adm-art-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value as CategoryId)}>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex justify-end gap-3">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary">
          Save
        </button>
      </div>
    </form>
  );
}

type ArtFilter = "all" | "visible" | "hidden" | CategoryId;

export function ArtworksAdmin({
  snap,
  act,
  ask,
  run,
}: {
  snap: AdminSnapshot;
  act: Act;
  ask: AskConfirm;
  run: (p: StatePatch, msg?: string) => void;
}) {
  const [filter, setFilter] = useState<ArtFilter>("all");
  const [editing, setEditing] = useState<AdminSubmission | null>(null);
  const s = snap.state;
  const list = snap.submissions.filter((x) =>
    filter === "all" ? true : filter === "visible" ? !x.hidden : filter === "hidden" ? !!x.hidden : x.category === filter,
  );

  const downloadAll = () => {
    // Staggered so the browser accepts several downloads.
    snap.submissions.forEach((x, i) => setTimeout(() => downloadPng(x.doc, pngName(x)), i * 250));
  };

  return (
    <div className="space-y-4">
      <SectionTitle icon="gallery" title="Artworks">
        <Link href="/gallery" target="_blank" className="btn btn-sm btn-cyan">
          <PixelIcon name="gallery" size={14} /> Open gallery
        </Link>
        <button type="button" className="btn btn-sm btn-ghost" onClick={downloadAll} disabled={!snap.submissions.length}>
          <PixelIcon name="download" size={14} /> All PNGs
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => exportResults(snap)} disabled={!snap.submissions.length}>
          <PixelIcon name="download" size={14} /> Results CSV
        </button>
      </SectionTitle>

      <div className="grid gap-3 md:grid-cols-3">
        <Switch
          checked={s.submissionsOpen}
          onChange={(v) => run({ submissionsOpen: v }, v ? "Submissions opened" : "Submissions closed")}
          label="Submissions open"
        />
        <Switch checked={s.galleryOpen} onChange={(v) => run({ galleryOpen: v }, v ? "Gallery opened" : "Gallery closed")} label="Gallery open" />
        <Switch
          checked={s.awards.revealed}
          onChange={(v) => run({ awards: { revealed: v } }, v ? "Results revealed" : "Results hidden")}
          label="Results revealed"
        />
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter artworks">
        {(
          [
            { id: "all", label: `All (${snap.submissions.length})` },
            { id: "visible", label: "Visible" },
            { id: "hidden", label: `Hidden (${snap.submissions.filter((x) => x.hidden).length})` },
            ...CATEGORIES.map((c) => ({ id: c.id, label: c.name })),
          ] as { id: ArtFilter; label: string }[]
        ).map((o) => (
          <button key={o.id} type="button" className="btn btn-sm btn-ghost !min-h-10" aria-pressed={filter === o.id} onClick={() => setFilter(o.id)}>
            {o.label}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <p className="panel-dark p-6 text-center">No artworks here.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {list.map((x) => {
            const best = s.awards.bestPixelArt === x.id;
            const creative = s.awards.mostCreative === x.id;
            return (
              <article key={x.id} className={`panel flex flex-col ${x.hidden ? "opacity-70" : ""}`}>
                <div className="flex items-center gap-2 border-b-[3px] border-ink bg-violet-deep px-3 py-1.5 text-white">
                  <span className="font-pixel text-lg font-bold">#{x.number}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold">{x.title}</span>
                  {x.hidden && <span className="badge !bg-danger">Hidden</span>}
                  <span className="badge">
                    <PixelIcon name="heart" size={12} /> {x.votes}
                  </span>
                </div>
                <div className={`grid gap-2 p-3 ${x.before ? "grid-cols-2" : ""}`}>
                  {x.before && (
                    <figure>
                      <Artwork doc={x.before} label={`${x.title}, before the constraint`} />
                      <figcaption className="text-center text-xs">Before</figcaption>
                    </figure>
                  )}
                  <figure>
                    <Artwork doc={x.doc} label={x.title} />
                    {x.before && <figcaption className="text-center text-xs">After</figcaption>}
                  </figure>
                </div>
                <div className="mt-auto space-y-2 px-3 pb-3 text-sm">
                  <p>
                    <strong>{x.pseudonym}</strong> ({x.fullName}) · {categoryName(x.category)}
                    {x.constraintId ? ` · ${constraintInfo(x.constraintId)?.name}` : ""}
                  </p>
                  <p className="text-xs text-muted">Submitted {fmtTime(x.submittedAt)}</p>
                  {(best || creative) && (
                    <div className="flex flex-wrap gap-1">
                      {best && <span className="badge !bg-sun">Best pixel art</span>}
                      {creative && <span className="badge !bg-sun">Most creative</span>}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      className={`btn btn-sm ${best ? "btn-primary" : ""}`}
                      aria-pressed={best}
                      disabled={x.hidden}
                      title={x.hidden ? "Hidden artworks cannot receive awards" : undefined}
                      onClick={() => run({ awards: { bestPixelArt: best ? null : x.id } })}
                    >
                      Best art
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${creative ? "btn-primary" : ""}`}
                      aria-pressed={creative}
                      disabled={x.hidden}
                      title={x.hidden ? "Hidden artworks cannot receive awards" : undefined}
                      onClick={() => run({ awards: { mostCreative: creative ? null : x.id } })}
                    >
                      Most creative
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <RowButton icon="rename" label="Edit" onClick={() => setEditing(x)} />
                    <RowButton
                      icon={x.hidden ? "eye" : "eyeOff"}
                      label={x.hidden ? "Show" : "Hide"}
                      tone="warn"
                      title={x.hidden ? "Show in the public gallery" : "Hide from the public gallery (its votes are removed)"}
                      onClick={() => act(() => adminUpdateSubmission(x.id, { hidden: !x.hidden }), x.hidden ? "Artwork shown in the gallery" : "Artwork hidden from the gallery")}
                    />
                    <RowButton icon="download" label="PNG" onClick={() => downloadPng(x.doc, pngName(x))} />
                    <RowButton
                      icon="trash"
                      label="Delete"
                      tone="danger"
                      onClick={() =>
                        ask({
                          title: `Delete artwork #${x.number}?`,
                          danger: true,
                          confirmLabel: "Delete",
                          message: (
                            <>
                              <strong>“{x.title}”</strong> by {x.pseudonym} is removed with its votes and awards. The participant can submit again while submissions are open.
                            </>
                          ),
                          onConfirm: () => act(() => adminDeleteSubmission(x.id), "Artwork deleted"),
                        })
                      }
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <EditArtwork s={editing} onClose={() => setEditing(null)} act={act} />
    </div>
  );
}

// =========================================================== votes

export function VotesAdmin({
  snap,
  act,
  ask,
  run,
}: {
  snap: AdminSnapshot;
  act: Act;
  ask: AskConfirm;
  run: (p: StatePatch, msg?: string) => void;
}) {
  const ranked = ranking(snap);
  const max = Math.max(1, ...ranked.map((s) => s.votes));
  const voters = snap.participants.length;
  const turnout = voters ? Math.round((snap.votes.length / voters) * 100) : 0;
  return (
    <div className="space-y-4">
      <SectionTitle icon="heart" title="Public vote">
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => exportResults(snap)} disabled={!snap.submissions.length}>
          <PixelIcon name="download" size={14} /> Results CSV
        </button>
        <button
          type="button"
          className="btn btn-sm btn-danger"
          disabled={!snap.votes.length}
          onClick={() =>
            ask({
              title: "Reset every vote?",
              danger: true,
              confirmLabel: "Reset votes",
              message: `All ${snap.votes.length} votes are deleted. Participants can vote again while voting is open.`,
              onConfirm: () => act(adminResetVotes, "All votes reset"),
            })
          }
        >
          <PixelIcon name="trash" size={14} /> Reset votes
        </button>
      </SectionTitle>

      <div className="grid gap-3 md:grid-cols-2">
        <Switch checked={snap.state.votingOpen} onChange={(v) => run({ votingOpen: v }, v ? "Voting opened" : "Voting closed")} label="Public vote open" description="Participants vote once, not for themselves." />
        <div className="panel-dark flex items-center gap-4 px-3 py-2">
          <div>
            <div className="font-pixel text-2xl font-bold text-cyan">{snap.votes.length}</div>
            <div className="text-xs text-lilac">votes cast</div>
          </div>
          <div>
            <div className="font-pixel text-2xl font-bold text-cyan">{turnout}%</div>
            <div className="text-xs text-lilac">turnout ({voters} participants)</div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
        <Card title="Tally" icon="star">
          {ranked.length === 0 ? (
            <p className="text-sm text-lilac">No artworks yet.</p>
          ) : (
            <ol className="space-y-2">
              {ranked.map((s) => {
                const place = ranked.findIndex((r) => r.votes === s.votes) + 1;
                const isLeader = s.votes > 0 && s.votes === max;
                return (
                  <li key={s.id} className="flex items-center gap-3">
                    <span className="font-pixel w-6 text-right text-lilac">{place}.</span>
                    <div className="w-10 shrink-0">
                      <Artwork doc={s.doc} label={s.title} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">
                        <strong>#{s.number}</strong> {s.title} · {s.pseudonym}
                      </p>
                      <div className="h-3 border-2 border-ink bg-night">
                        <div className={`h-full ${isLeader ? "bg-sun" : "bg-magenta"}`} style={{ width: `${(s.votes / max) * 100}%` }} />
                      </div>
                    </div>
                    <span className="font-pixel w-8 text-right text-lg">{s.votes}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </Card>

        <Card title={`Ballots (${snap.votes.length})`} icon="list">
          {snap.votes.length === 0 ? (
            <p className="text-sm text-lilac">No votes yet.</p>
          ) : (
            <ul className="max-h-[32rem] space-y-1.5 overflow-y-auto pr-1 text-sm">
              {snap.votes.map((v) => (
                <li key={v.voterId} className="flex items-center gap-2 border-b-2 border-night-3 pb-1.5 last:border-0">
                  <span className="min-w-0 flex-1 truncate">
                    <strong>{v.voter}</strong> → {v.number !== null ? `#${v.number} ` : ""}
                    {v.title}
                  </span>
                  <RowButton icon="close" label="Remove" tone="danger" onClick={() => act(() => adminDeleteVote(v.voterId), "Vote removed")} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
