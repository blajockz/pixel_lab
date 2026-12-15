"use client";

import { useState } from "react";
import {
  ApiError,
  adminClearDraft,
  adminDeleteParticipant,
  adminDeleteRegistration,
  adminSaveRegistration,
  adminSetBlocked,
  adminSignOutParticipant,
  adminUpdateParticipant,
  adminUpdatePlatform,
  type AdminParticipant,
  type AdminRegistration,
  type AdminSnapshot,
} from "@/lib/api";
import { CATEGORIES, categoryName } from "@/lib/catalog";
import { formatPhone, sanitizePhoneInput } from "@/lib/phone";
import { ACADEMIC_YEARS, type FieldErrors } from "@/lib/validate";
import type { CategoryId } from "@/lib/types";
import { Artwork } from "../artwork";
import { PixelIcon } from "../pixel-icon";
import { Modal, Switch } from "../ui";
import type { Act, AskConfirm } from "./admin";
import { downloadCsv, downloadPng, fmtTime, RowButton, SectionTitle } from "./shared";

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const matches = (q: string, ...fields: (string | null | undefined)[]) =>
  !q || fields.some((f) => f && norm(f).includes(norm(q)));
const digits = (s: string) => s.replace(/\D/g, "");

function SearchBox({ value, onChange, placeholder, id }: { value: string; onChange: (v: string) => void; placeholder: string; id: string }) {
  return (
    <div className="min-w-[14rem] flex-1">
      <label htmlFor={id} className="sr-only">
        Search
      </label>
      <input id={id} type="search" className="input !min-h-10 !py-1.5" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function Filters<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { id: T; label: string }[] }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter">
      {options.map((o) => (
        <button key={o.id} type="button" className="btn btn-sm btn-ghost !min-h-10" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// =========================================================== registrations

type RegValues = {
  fullName: string;
  phone: string;
  field: string;
  academicYear: string;
  affiliation: "" | "intern" | "extern";
  school: string;
};

const EMPTY: RegValues = { fullName: "", phone: "", field: "", academicYear: "", affiliation: "", school: "" };

function RegistrationDialog({
  editing,
  onClose,
  onSaved,
}: {
  /** null = closed, "new" = add, otherwise the registration to edit. */
  editing: AdminRegistration | "new" | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  return (
    <Modal open={!!editing} onClose={onClose} title={editing === "new" ? "Add a registration" : "Edit registration"} icon="rename" wide>
      {editing && <RegistrationForm key={editing === "new" ? "new" : editing.id} editing={editing} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

function RegistrationForm({
  editing,
  onClose,
  onSaved,
}: {
  editing: AdminRegistration | "new";
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [values, setValues] = useState<RegValues>(() =>
    editing === "new"
      ? EMPTY
      : {
          fullName: editing.fullName,
          phone: sanitizePhoneInput(editing.phone),
          field: editing.field,
          academicYear: editing.academicYear,
          affiliation: editing.affiliation,
          school: editing.school ?? "",
        },
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof RegValues>(k: K, v: RegValues[K]) => {
    setValues((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const err = (k: keyof RegValues) =>
    errors[k] ? (
      <p id={`adm-${k}-error`} className="field-error">
        {errors[k]}
      </p>
    ) : null;
  const aria = (k: keyof RegValues) => ({ "aria-invalid": !!errors[k], "aria-describedby": errors[k] ? `adm-${k}-error` : undefined });

  return (
    <form
      noValidate
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setFormError(null);
        try {
          await adminSaveRegistration(editing === "new" ? null : editing.id, values);
          onSaved(editing === "new" ? `${values.fullName.trim()} registered` : "Registration saved");
          onClose();
        } catch (error) {
          if (error instanceof ApiError && error.fields) setErrors(error.fields);
          setFormError(error instanceof Error ? error.message : "Could not save.");
          setBusy(false);
        }
      }}
    >
      <div className="sm:col-span-2">
        <label htmlFor="adm-fullName" className="label">
          Full name
        </label>
        <input id="adm-fullName" className="input" value={values.fullName} onChange={(e) => set("fullName", e.target.value)} {...aria("fullName")} autoFocus />
        {err("fullName")}
      </div>
      <div>
        <label htmlFor="adm-phone" className="label">
          Phone number
        </label>
        <input
          id="adm-phone"
          className="input font-mono"
          type="tel"
          inputMode="numeric"
          maxLength={10}
          pattern="0[67][0-9]{8}"
          placeholder="0612345678"
          value={values.phone}
          onChange={(e) => set("phone", sanitizePhoneInput(e.target.value))}
          {...aria("phone")}
        />
        {err("phone")}
      </div>
      <div>
        <label htmlFor="adm-field" className="label">
          Field
        </label>
        <input id="adm-field" className="input" value={values.field} onChange={(e) => set("field", e.target.value)} {...aria("field")} />
        {err("field")}
      </div>
      <div>
        <label htmlFor="adm-academicYear" className="label">
          Academic year
        </label>
        <select id="adm-academicYear" className="input" value={values.academicYear} onChange={(e) => set("academicYear", e.target.value)} {...aria("academicYear")}>
          <option value="" disabled>
            Choose…
          </option>
          {ACADEMIC_YEARS.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        {err("academicYear")}
      </div>
      <fieldset {...aria("affiliation")}>
        <legend className="label">Intern or Extern</legend>
        <div className="grid grid-cols-2 gap-3">
          {(["intern", "extern"] as const).map((a) => (
            <label key={a} className="choice">
              <input type="radio" name="adm-affiliation" value={a} className="sr-only" checked={values.affiliation === a} onChange={() => set("affiliation", a)} />
              {a === "intern" ? "Intern" : "Extern"}
            </label>
          ))}
        </div>
        {err("affiliation")}
      </fieldset>
      {values.affiliation === "extern" && (
        <div className="border-l-4 border-violet pl-3 sm:col-span-2">
          <label htmlFor="adm-school" className="label">
            School
          </label>
          <input id="adm-school" className="input" value={values.school} onChange={(e) => set("school", e.target.value)} {...aria("school")} />
          {err("school")}
        </div>
      )}
      {formError && (
        <p className="field-error sm:col-span-2" role="alert">
          {formError}
        </p>
      )}
      <div className="flex justify-end gap-3 sm:col-span-2">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

type RegFilter = "all" | "in" | "out" | "blocked" | "extern";

export function RegistrationsAdmin({ snap, act, ask }: { snap: AdminSnapshot; act: Act; ask: AskConfirm }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<RegFilter>("all");
  const [editing, setEditing] = useState<AdminRegistration | "new" | null>(null);

  const list = [...snap.registrations]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((r) =>
      filter === "in" ? r.checkedIn : filter === "out" ? !r.checkedIn : filter === "blocked" ? !!r.blocked : filter === "extern" ? r.affiliation === "extern" : true,
    )
    .filter((r) => matches(q, r.fullName, r.field, r.school, r.academicYear) || (digits(q).length > 2 && r.phone.includes(digits(q))));

  const exportCsv = () =>
    downloadCsv(
      [
        ["Full name", "Phone", "Field", "Academic year", "Affiliation", "School", "Registered at", "Checked in", "Blocked"],
        ...snap.registrations.map((r) => [
          r.fullName,
          formatPhone(r.phone),
          r.field,
          r.academicYear,
          r.affiliation,
          r.school,
          new Date(r.createdAt).toLocaleString(),
          r.checkedIn ? "yes" : "no",
          r.blocked ? "yes" : "no",
        ]),
      ],
      "pixel-lab-registrations.csv",
    );

  return (
    <div className="space-y-4">
      <SectionTitle icon="list" title="Registrations">
        <button type="button" className="btn btn-sm btn-primary" onClick={() => setEditing("new")}>
          <PixelIcon name="plus" size={14} /> Add
        </button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={exportCsv} disabled={!snap.registrations.length}>
          <PixelIcon name="download" size={14} /> CSV
        </button>
      </SectionTitle>

      <div className="grid gap-3 md:grid-cols-2">
        <Switch
          checked={snap.state.registrationOpen}
          onChange={(v) => act(() => adminUpdatePlatform({ registrationOpen: v }), `Registration ${v ? "opened" : "closed"}`, { registrationOpen: v })}
          label="Registration desk open"
          description="When off, /register shows “Registration closed”."
        />
        <Switch
          checked={snap.state.checkInOpen}
          onChange={(v) => act(() => adminUpdatePlatform({ checkInOpen: v }), `Check-in ${v ? "opened" : "closed"}`, { checkInOpen: v })}
          label="Check-in open"
          description="When off, nobody new can enter on /access."
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SearchBox id="reg-search" value={q} onChange={setQ} placeholder="Search name, phone, field, school…" />
        <Filters<RegFilter>
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: "All" },
            { id: "in", label: "Checked in" },
            { id: "out", label: "Not yet" },
            { id: "blocked", label: "Blocked" },
            { id: "extern", label: "Extern" },
          ]}
        />
      </div>

      {list.length === 0 ? (
        <p className="panel-dark p-6 text-center">{snap.registrations.length ? "No registration matches." : "No registrations yet."}</p>
      ) : (
        <>
          {/* Mobile card layout (avoids horizontal scrolling a 960px table on phones) */}
          <ul className="space-y-3 md:hidden">
            {list.map((r) => (
              <li key={r.id} className={`panel-dark space-y-2 p-3 text-sm ${r.blocked ? "opacity-60" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-cream">{r.fullName}</span>
                  <div className="flex flex-wrap gap-1">
                    {r.checkedIn ? <span className="badge !bg-success">Checked in</span> : <span className="badge !bg-[#4a4560] !text-cream">Not yet</span>}
                    {r.blocked && <span className="badge !bg-danger">Blocked</span>}
                  </div>
                </div>
                <div className="space-y-0.5 text-xs text-lilac">
                  <p className="font-mono text-cream/90">{formatPhone(r.phone)}</p>
                  <p>
                    {r.field} · {r.academicYear} · {r.affiliation === "extern" ? `Extern (${r.school ?? "—"})` : "Intern"}
                  </p>
                  <p>Registered {fmtTime(r.createdAt)}</p>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <RowButton icon="rename" label="Edit" onClick={() => setEditing(r)} />
                  <RowButton
                    icon={r.blocked ? "unlock" : "ban"}
                    label={r.blocked ? "Unblock" : "Block"}
                    tone="warn"
                    onClick={() => act(() => adminSetBlocked(r.id, !r.blocked), `${r.fullName} ${r.blocked ? "unblocked" : "blocked"}`)}
                  />
                  <RowButton
                    icon="trash"
                    label="Delete"
                    tone="danger"
                    onClick={() =>
                      ask({
                        title: "Delete this registration?",
                        danger: true,
                        confirmLabel: "Delete",
                        message: (
                          <>
                            <strong>{r.fullName}</strong> will be removed
                            {r.checkedIn ? ", together with their participant session, drawing, artwork and vote" : ""}. This cannot be undone.
                          </>
                        ),
                        onConfirm: () => act(() => adminDeleteRegistration(r.id), "Registration deleted"),
                      })
                    }
                  />
                </div>
              </li>
            ))}
          </ul>

          {/* Desktop table */}
          <div className="panel-dark hidden overflow-x-auto md:block">
            <table className="w-full min-w-[60rem] text-left text-sm">
            <thead className="font-pixel bg-night-3 text-lilac">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Phone</th>
                <th className="px-3 py-2">Field · Year</th>
                <th className="px-3 py-2">Affiliation</th>
                <th className="px-3 py-2">Registered</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className={`border-t-2 border-night-3 ${r.blocked ? "opacity-60" : ""}`}>
                  <td className="px-3 py-2 font-semibold">{r.fullName}</td>
                  <td className="px-3 py-2 font-mono">{formatPhone(r.phone)}</td>
                  <td className="px-3 py-2">
                    {r.field} · {r.academicYear}
                  </td>
                  <td className="px-3 py-2">{r.affiliation === "extern" ? `Extern · ${r.school ?? "—"}` : "Intern"}</td>
                  <td className="px-3 py-2 text-xs text-lilac">{fmtTime(r.createdAt)}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {r.checkedIn ? <span className="badge !bg-success">Checked in</span> : <span className="badge !bg-[#4a4560] !text-cream">Not yet</span>}
                      {r.blocked && <span className="badge !bg-danger">Blocked</span>}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1.5">
                      <RowButton icon="rename" label="Edit" onClick={() => setEditing(r)} />
                      <RowButton
                        icon={r.blocked ? "unlock" : "ban"}
                        label={r.blocked ? "Unblock" : "Block"}
                        tone="warn"
                        onClick={() => act(() => adminSetBlocked(r.id, !r.blocked), `${r.fullName} ${r.blocked ? "unblocked" : "blocked"}`)}
                      />
                      <RowButton
                        icon="trash"
                        label="Delete"
                        tone="danger"
                        onClick={() =>
                          ask({
                            title: "Delete this registration?",
                            danger: true,
                            confirmLabel: "Delete",
                            message: (
                              <>
                                <strong>{r.fullName}</strong> will be removed
                                {r.checkedIn ? ", together with their participant session, drawing, artwork and vote" : ""}. This cannot be undone.
                              </>
                            ),
                            onConfirm: () => act(() => adminDeleteRegistration(r.id), "Registration deleted"),
                          })
                        }
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      )}
      <p className="text-xs text-lilac">
        {list.length} of {snap.registrations.length} shown · {snap.registrations.filter((r) => r.checkedIn).length} checked in ·{" "}
        {snap.registrations.filter((r) => r.affiliation === "extern").length} extern
      </p>

      <RegistrationDialog editing={editing} onClose={() => setEditing(null)} onSaved={(msg) => act(() => undefined, msg)} />
    </div>
  );
}

// =========================================================== participants

function ParticipantDialog({ p, onClose, act }: { p: AdminParticipant | null; onClose: () => void; act: Act }) {
  return (
    <Modal open={!!p} onClose={onClose} title="Edit participant" icon="user">
      {p && <ParticipantForm key={p.id} p={p} onClose={onClose} act={act} />}
    </Modal>
  );
}

function ParticipantForm({ p, onClose, act }: { p: AdminParticipant; onClose: () => void; act: Act }) {
  const [pseudonym, setPseudonym] = useState(p.pseudonym ?? "");
  const [category, setCategory] = useState<CategoryId | "">(p.category ?? "");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const changedName = pseudonym !== (p.pseudonym ?? "");
        const trimmed = pseudonym.replace(/\s+/g, " ").trim();
        if (changedName && trimmed.length < 2) {
          setError("A pseudonym needs at least 2 characters.");
          return;
        }
        const ok = await act(
          () =>
            adminUpdateParticipant(p.id, {
              pseudonym: changedName ? pseudonym : undefined,
              category: category && category !== p.category ? category : undefined,
            }),
          "Participant updated",
        );
        if (ok) onClose();
      }}
    >
      <p className="text-sm">
        {p.fullName} · <span className="badge">{p.sessionCode}</span>
      </p>
      <div>
        <label htmlFor="adm-pseudo" className="label">
          Pseudonym (public)
        </label>
        <input
          id="adm-pseudo"
          className="input"
          maxLength={20}
          value={pseudonym}
          onChange={(e) => {
            setPseudonym(e.target.value);
            setError(null);
          }}
          aria-invalid={!!error}
          aria-describedby={error ? "adm-pseudo-err" : undefined}
          autoFocus
        />
        {error && (
          <p id="adm-pseudo-err" className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div>
        <label htmlFor="adm-cat" className="label">
          Category
        </label>
        <select id="adm-cat" className="input" value={category} onChange={(e) => setCategory(e.target.value as CategoryId)}>
          <option value="" disabled>
            Not chosen yet
          </option>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-muted">Their artwork (if submitted) follows the new pseudonym and category.</p>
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

type PartFilter = "all" | "online" | "submitted" | "drawing" | "blocked" | CategoryId;

export function ParticipantsAdmin({ snap, act, ask }: { snap: AdminSnapshot; act: Act; ask: AskConfirm }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<PartFilter>("all");
  const [editing, setEditing] = useState<AdminParticipant | null>(null);

  const list = snap.participants
    .filter((p) =>
      filter === "all"
        ? true
        : filter === "online"
          ? p.online
          : filter === "submitted"
            ? p.submissionNumber !== null
            : filter === "drawing"
              ? !!p.draft && p.submissionNumber === null
              : filter === "blocked"
                ? p.blocked
                : p.category === filter,
    )
    .filter((p) => matches(q, p.pseudonym, p.fullName, p.sessionCode) || (digits(q).length > 2 && p.phone.includes(digits(q))));

  const exportCsv = () =>
    downloadCsv(
      [
        ["Session", "Pseudonym", "Full name", "Phone", "Category", "Checked in at", "Pixels drawn", "Last edit", "Submission #", "Voted for #", "Blocked"],
        ...snap.participants.map((p) => [
          p.sessionCode,
          p.pseudonym,
          p.fullName,
          formatPhone(p.phone),
          categoryName(p.category),
          p.createdAt ? new Date(p.createdAt).toLocaleString() : "",
          p.draft?.pixels ?? 0,
          p.draft ? new Date(p.draft.updatedAt).toLocaleString() : "",
          p.submissionNumber,
          p.votedFor,
          p.blocked ? "yes" : "no",
        ]),
      ],
      "pixel-lab-participants.csv",
    );

  return (
    <div className="space-y-4">
      <SectionTitle icon="users" title="Participants">
        <span className="text-sm text-lilac">
          {snap.online} online · {snap.participants.length} checked in
        </span>
        <button type="button" className="btn btn-sm btn-ghost" onClick={exportCsv} disabled={!snap.participants.length}>
          <PixelIcon name="download" size={14} /> CSV
        </button>
      </SectionTitle>

      <div className="flex flex-wrap items-center gap-3">
        <SearchBox id="part-search" value={q} onChange={setQ} placeholder="Search pseudonym, name, session ID, phone…" />
        <Filters<PartFilter>
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: "All" },
            { id: "online", label: "Online" },
            { id: "drawing", label: "Drawing" },
            { id: "submitted", label: "Submitted" },
            { id: "blocked", label: "Blocked" },
            ...CATEGORIES.map((c) => ({ id: c.id as PartFilter, label: c.name })),
          ]}
        />
      </div>

      {list.length === 0 ? (
        <p className="panel-dark p-6 text-center">{snap.participants.length ? "No participant matches." : "Nobody has checked in yet."}</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {list.map((p) => (
            <article key={p.id} className={`panel-dark flex gap-3 p-3 ${p.blocked ? "opacity-60" : ""}`}>
              <div className="w-24 shrink-0">
                {p.draft ? (
                  <Artwork doc={p.draft.doc} label={`Current drawing of ${p.pseudonym ?? p.sessionCode}`} />
                ) : (
                  <div className="checker flex aspect-square items-center justify-center border-[3px] border-ink text-center text-xs text-ink">No drawing</div>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`h-3 w-3 border-2 border-ink ${p.online ? "bg-success" : "bg-[#4a4560]"}`} title={p.online ? "Online" : "Offline"} aria-label={p.online ? "Online" : "Offline"} />
                  <strong className="font-pixel truncate text-lg">{p.pseudonym ?? "(no pseudonym yet)"}</strong>
                  <span className="badge">{p.sessionCode}</span>
                  {p.blocked && <span className="badge !bg-danger">Blocked</span>}
                </div>
                <p className="truncate text-sm">
                  {p.fullName} · <span className="font-mono">{formatPhone(p.phone)}</span>
                </p>
                <p className="text-xs text-lilac">
                  {categoryName(p.category)} · {p.draft ? `${p.draft.pixels} px, ${p.draft.layers} layer${p.draft.layers > 1 ? "s" : ""}, edited ${fmtTime(p.draft.updatedAt)}` : "no drawing"}
                  {p.submissionNumber !== null ? ` · submitted #${p.submissionNumber}` : ""}
                  {p.votedFor !== null ? ` · voted #${p.votedFor}` : ""}
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <RowButton icon="rename" label="Edit" onClick={() => setEditing(p)} />
                  <RowButton
                    icon="logout"
                    label="Sign out"
                    title="Sign out of every device (they check in again with their number)"
                    onClick={() => act(() => adminSignOutParticipant(p.id), `${p.pseudonym ?? p.sessionCode} signed out`)}
                  />
                  {p.draft && <RowButton icon="download" label="PNG" onClick={() => downloadPng(p.draft!.doc, `${p.sessionCode}-${p.pseudonym ?? "draft"}`)} />}
                  <RowButton
                    icon="eraser"
                    label="Clear drawing"
                    tone="warn"
                    disabled={!p.draft}
                    onClick={() =>
                      ask({
                        title: "Clear this drawing?",
                        danger: true,
                        confirmLabel: "Clear",
                        message: (
                          <>
                            The saved drawing of <strong>{p.pseudonym ?? p.sessionCode}</strong> is erased from the server copy. If their studio is open, their next autosave may restore it from their device.
                          </>
                        ),
                        onConfirm: () => act(() => adminClearDraft(p.id), "Drawing cleared"),
                      })
                    }
                  />
                  <RowButton
                    icon={p.blocked ? "unlock" : "ban"}
                    label={p.blocked ? "Unblock" : "Block"}
                    tone="warn"
                    onClick={() => act(() => adminSetBlocked(p.registrationId, !p.blocked), `${p.pseudonym ?? p.sessionCode} ${p.blocked ? "unblocked" : "blocked"}`)}
                  />
                  <RowButton
                    icon="trash"
                    label="Delete"
                    tone="danger"
                    onClick={() =>
                      ask({
                        title: "Delete this participant?",
                        danger: true,
                        confirmLabel: "Delete",
                        message: (
                          <>
                            Removes the session of <strong>{p.pseudonym ?? p.sessionCode}</strong> with their drawing, artwork and vote. Their registration stays, so they can check in again and start over.
                          </>
                        ),
                        onConfirm: () => act(() => adminDeleteParticipant(p.id), "Participant deleted"),
                      })
                    }
                  />
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <ParticipantDialog p={editing} onClose={() => setEditing(null)} act={act} />
    </div>
  );
}
