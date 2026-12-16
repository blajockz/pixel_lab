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

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const matches = (q: string, ...fields: (string | null | undefined)[]) =>
  !q || fields.some((f) => f && norm(f).includes(norm(q)));
const digits = (s: string) => s.replace(/\D/g, "");

function LiveSyncBadge({ lastSyncedAt, onRefresh }: { lastSyncedAt?: number | null; onRefresh?: () => void }) {
  return (
    <div className="flex items-center gap-1.5">
      <span
        className="badge !bg-night-3 !text-cream"
        title="Automatically refreshes every 2.5 seconds"
      >
        <span className="inline-block h-2 w-2 animate-pulse bg-success" aria-hidden />
        LIVE{lastSyncedAt ? ` · ${fmtTime(lastSyncedAt)}` : ""}
      </span>
      {onRefresh && (
        <button
          type="button"
          className="btn btn-sm btn-ghost !min-h-8 !px-2 !text-xs"
          onClick={onRefresh}
          title="Refresh now"
        >
          Refresh
        </button>
      )}
    </div>
  );
}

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

/** Inline 1-click category dropdown used on both Participants and Registrations views. */
function InlineCategorySelect({
  participantId,
  category,
  label,
  act,
}: {
  participantId: string;
  category: CategoryId | null;
  label: string;
  act: Act;
}) {
  return (
    <select
      aria-label={`Category for ${label}`}
      className="input !min-h-8 !w-auto !py-0.5 !pl-2 !pr-7 !text-xs"
      value={category ?? ""}
      onChange={(e) => {
        const next = (e.target.value || null) as CategoryId | null;
        if (next === category) return;
        void act(
          () => adminUpdateParticipant(participantId, { category: next }),
          next ? `${label}: category set to ${categoryName(next)}` : `${label}: category cleared`,
        );
      }}
    >
      <option value="">No category</option>
      {CATEGORIES.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

// =========================================================== unified person editor

type EditablePerson = {
  /** Registration id (null when adding a brand-new registration). */
  registrationId: string | null;
  /** Participant id (present when the person has checked in). */
  participantId: string | null;
  sessionCode?: string | null;
  fullName: string;
  phone: string;
  field: string;
  academicYear: string;
  affiliation: "" | "intern" | "extern";
  school: string;
  pseudonym: string;
  category: CategoryId | "";
};

const EMPTY_PERSON: EditablePerson = {
  registrationId: null,
  participantId: null,
  fullName: "",
  phone: "",
  field: "",
  academicYear: "",
  affiliation: "",
  school: "",
  pseudonym: "",
  category: "",
};

function fromRegistration(r: AdminRegistration): EditablePerson {
  return {
    registrationId: r.id,
    participantId: r.participantId,
    fullName: r.fullName,
    phone: sanitizePhoneInput(r.phone),
    field: r.field,
    academicYear: r.academicYear,
    affiliation: r.affiliation,
    school: r.school ?? "",
    pseudonym: r.pseudonym ?? "",
    category: r.category ?? "",
  };
}

function fromParticipant(p: AdminParticipant): EditablePerson {
  return {
    registrationId: p.registrationId,
    participantId: p.id,
    sessionCode: p.sessionCode,
    fullName: p.fullName,
    phone: sanitizePhoneInput(p.phone),
    field: p.field,
    academicYear: p.academicYear,
    affiliation: p.affiliation,
    school: p.school ?? "",
    pseudonym: p.pseudonym ?? "",
    category: p.category ?? "",
  };
}

function PersonEditDialog({
  editing,
  onClose,
  onSaved,
}: {
  editing: EditablePerson | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const isNew = editing?.registrationId === null;
  return (
    <Modal
      open={!!editing}
      onClose={onClose}
      title={isNew ? "Add a registration" : "Edit person & profile"}
      icon="rename"
      wide
    >
      {editing && (
        <PersonEditForm
          key={editing.registrationId ?? "new"}
          initial={editing}
          onClose={onClose}
          onSaved={onSaved}
        />
      )}
    </Modal>
  );
}

function PersonEditForm({
  initial,
  onClose,
  onSaved,
}: {
  initial: EditablePerson;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const isNew = initial.registrationId === null;
  const [values, setValues] = useState<EditablePerson>(initial);
  const [errors, setErrors] = useState<FieldErrors & { pseudonym?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof EditablePerson>(k: K, v: EditablePerson[K]) => {
    setValues((x) => ({ ...x, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const err = (k: keyof (FieldErrors & { pseudonym?: string })) =>
    errors[k] ? (
      <p id={`adm-${k}-error`} className="field-error">
        {errors[k]}
      </p>
    ) : null;

  const aria = (k: keyof (FieldErrors & { pseudonym?: string })) => ({
    "aria-invalid": !!errors[k],
    "aria-describedby": errors[k] ? `adm-${k}-error` : undefined,
  });

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const changedPseudo = values.participantId && values.pseudonym !== initial.pseudonym;
    const trimmedPseudo = values.pseudonym.replace(/\s+/g, " ").trim();
    if (changedPseudo && trimmedPseudo.length < 2) {
      setErrors((prev) => ({ ...prev, pseudonym: "A pseudonym needs at least 2 characters." }));
      return;
    }

    setBusy(true);
    try {
      const regChanged =
        isNew ||
        values.fullName !== initial.fullName ||
        values.phone !== initial.phone ||
        values.field !== initial.field ||
        values.academicYear !== initial.academicYear ||
        values.affiliation !== initial.affiliation ||
        values.school !== initial.school;

      if (regChanged) {
        await adminSaveRegistration(initial.registrationId, {
          fullName: values.fullName,
          phone: values.phone,
          field: values.field,
          academicYear: values.academicYear,
          affiliation: values.affiliation,
          school: values.school,
        });
      }

      if (values.participantId) {
        const nextCat = (values.category || null) as CategoryId | null;
        const origCat = (initial.category || null) as CategoryId | null;
        const catChanged = nextCat !== origCat;
        if (changedPseudo || catChanged) {
          await adminUpdateParticipant(values.participantId, {
            ...(changedPseudo ? { pseudonym: values.pseudonym } : {}),
            ...(catChanged ? { category: nextCat } : {}),
          });
        }
      }

      onSaved(isNew ? `${values.fullName.trim()} registered` : `${values.fullName.trim() || "Person"} updated`);
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.fields) setErrors(error.fields);
      setFormError(error instanceof Error ? error.message : "Could not save.");
      setBusy(false);
    }
  }

  return (
    <form noValidate className="grid gap-4 sm:grid-cols-2" onSubmit={onSubmit}>
      {initial.sessionCode && (
        <div className="flex flex-wrap items-center gap-2 text-sm sm:col-span-2">
          <span className="badge !bg-cyan">{initial.sessionCode}</span>
          <span className="text-muted">Changes sync immediately to their Studio and Gallery.</span>
        </div>
      )}

      <div className="sm:col-span-2">
        <label htmlFor="adm-fullName" className="label">
          Full name
        </label>
        <input
          id="adm-fullName"
          className="input"
          value={values.fullName}
          onChange={(e) => set("fullName", e.target.value)}
          {...aria("fullName")}
          autoFocus
        />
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
        <select
          id="adm-academicYear"
          className="input"
          value={values.academicYear}
          onChange={(e) => set("academicYear", e.target.value)}
          {...aria("academicYear")}
        >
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
              <input
                type="radio"
                name="adm-affiliation"
                value={a}
                className="sr-only"
                checked={values.affiliation === a}
                onChange={() => set("affiliation", a)}
              />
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

      {values.participantId && (
        <div className="grid gap-4 border-t-2 border-dashed border-ink/35 pt-4 sm:col-span-2 sm:grid-cols-2">
          <div>
            <label htmlFor="adm-pseudo" className="label">
              Pseudonym (public)
            </label>
            <input
              id="adm-pseudo"
              className="input"
              maxLength={20}
              placeholder="Not chosen yet"
              value={values.pseudonym}
              onChange={(e) => set("pseudonym", e.target.value)}
              {...aria("pseudonym")}
            />
            {err("pseudonym")}
          </div>

          <div>
            <label htmlFor="adm-cat" className="label">
              Chosen category
            </label>
            <select
              id="adm-cat"
              className="input"
              value={values.category}
              onChange={(e) => set("category", e.target.value as CategoryId | "")}
            >
              <option value="">Not chosen yet</option>
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted">Their Studio and submitted artwork update automatically.</p>
          </div>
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

// =========================================================== registrations

type RegFilter = "all" | "in" | "out" | "blocked" | "extern";

export function RegistrationsAdmin({
  snap,
  act,
  ask,
  lastSyncedAt,
  onRefresh,
}: {
  snap: AdminSnapshot;
  act: Act;
  ask: AskConfirm;
  lastSyncedAt?: number | null;
  onRefresh?: () => void;
}) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<RegFilter>("all");
  const [editing, setEditing] = useState<EditablePerson | null>(null);

  const list = [...snap.registrations]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .filter((r) =>
      filter === "in" ? r.checkedIn : filter === "out" ? !r.checkedIn : filter === "blocked" ? !!r.blocked : filter === "extern" ? r.affiliation === "extern" : true,
    )
    .filter((r) => matches(q, r.fullName, r.pseudonym, r.field, r.school, r.academicYear) || (digits(q).length > 2 && r.phone.includes(digits(q))));

  const exportCsv = () =>
    downloadCsv(
      [
        ["Full name", "Pseudonym", "Phone", "Field", "Academic year", "Affiliation", "School", "Category", "Registered at", "Checked in", "Blocked"],
        ...snap.registrations.map((r) => [
          r.fullName,
          r.pseudonym ?? "",
          formatPhone(r.phone),
          r.field,
          r.academicYear,
          r.affiliation,
          r.school,
          categoryName(r.category),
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
        <LiveSyncBadge lastSyncedAt={lastSyncedAt} onRefresh={onRefresh} />
        <button type="button" className="btn btn-sm btn-primary" onClick={() => setEditing(EMPTY_PERSON)}>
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
        <SearchBox id="reg-search" value={q} onChange={setQ} placeholder="Search name, pseudonym, phone, field, school…" />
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
          {/* Mobile card layout */}
          <ul className="space-y-3 md:hidden">
            {list.map((r) => (
              <li key={r.id} className={`panel-dark space-y-2 p-3 text-sm ${r.blocked ? "opacity-60" : ""}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {r.checkedIn && (
                      <span
                        className={`h-2.5 w-2.5 border border-ink ${r.online ? "bg-success" : "bg-[#4a4560]"}`}
                        title={r.online ? "Online now" : "Offline"}
                      />
                    )}
                    <span className="font-semibold text-cream">{r.fullName}</span>
                    {r.pseudonym && <span className="text-xs text-cyan">({r.pseudonym})</span>}
                  </div>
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
                {r.participantId && (
                  <div className="flex items-center gap-2 pt-0.5 text-xs">
                    <span className="text-lilac">Category:</span>
                    <InlineCategorySelect participantId={r.participantId} category={r.category} label={r.pseudonym ?? r.fullName} act={act} />
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <RowButton icon="rename" label="Edit" onClick={() => setEditing(fromRegistration(r))} />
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
            <table className="w-full min-w-[66rem] text-left text-sm">
              <thead className="font-pixel bg-night-3 text-lilac">
                <tr>
                  <th className="px-3 py-2">Name / Pseudonym</th>
                  <th className="px-3 py-2">Phone</th>
                  <th className="px-3 py-2">Field · Year</th>
                  <th className="px-3 py-2">Affiliation</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id} className={`border-t-2 border-night-3 ${r.blocked ? "opacity-60" : ""}`}>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5 font-semibold">
                        {r.checkedIn && (
                          <span
                            className={`h-2.5 w-2.5 shrink-0 border border-ink ${r.online ? "bg-success" : "bg-[#4a4560]"}`}
                            title={r.online ? "Online now" : "Offline"}
                          />
                        )}
                        <span>{r.fullName}</span>
                      </div>
                      <p className="text-xs text-lilac">
                        {r.pseudonym ? <span className="text-cyan">{r.pseudonym}</span> : "No pseudonym"} · {fmtTime(r.createdAt)}
                      </p>
                    </td>
                    <td className="px-3 py-2 font-mono">{formatPhone(r.phone)}</td>
                    <td className="px-3 py-2">
                      {r.field} · {r.academicYear}
                    </td>
                    <td className="px-3 py-2">{r.affiliation === "extern" ? `Extern · ${r.school ?? "—"}` : "Intern"}</td>
                    <td className="px-3 py-2">
                      {r.participantId ? (
                        <InlineCategorySelect
                          participantId={r.participantId}
                          category={r.category}
                          label={r.pseudonym ?? r.fullName}
                          act={act}
                        />
                      ) : (
                        <span className="text-xs text-lilac">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        {r.checkedIn ? <span className="badge !bg-success">Checked in</span> : <span className="badge !bg-[#4a4560] !text-cream">Not yet</span>}
                        {r.blocked && <span className="badge !bg-danger">Blocked</span>}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1.5">
                        <RowButton icon="rename" label="Edit" onClick={() => setEditing(fromRegistration(r))} />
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

      <PersonEditDialog editing={editing} onClose={() => setEditing(null)} onSaved={(msg) => act(() => undefined, msg)} />
    </div>
  );
}

// =========================================================== participants

type PartFilter = "all" | "online" | "submitted" | "drawing" | "blocked" | CategoryId;

export function ParticipantsAdmin({
  snap,
  act,
  ask,
  lastSyncedAt,
  onRefresh,
}: {
  snap: AdminSnapshot;
  act: Act;
  ask: AskConfirm;
  lastSyncedAt?: number | null;
  onRefresh?: () => void;
}) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<PartFilter>("all");
  const [editing, setEditing] = useState<EditablePerson | null>(null);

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
    .filter(
      (p) =>
        matches(q, p.pseudonym, p.fullName, p.sessionCode, p.field, p.academicYear, p.school) ||
        (digits(q).length > 2 && p.phone.includes(digits(q))),
    );

  const exportCsv = () =>
    downloadCsv(
      [
        ["Session", "Pseudonym", "Full name", "Phone", "Field", "Academic year", "Affiliation", "School", "Category", "Checked in at", "Pixels drawn", "Last edit", "Submission #", "Voted for #", "Blocked"],
        ...snap.participants.map((p) => [
          p.sessionCode,
          p.pseudonym,
          p.fullName,
          formatPhone(p.phone),
          p.field,
          p.academicYear,
          p.affiliation,
          p.school ?? "",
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
        <LiveSyncBadge lastSyncedAt={lastSyncedAt} onRefresh={onRefresh} />
        <button type="button" className="btn btn-sm btn-ghost" onClick={exportCsv} disabled={!snap.participants.length}>
          <PixelIcon name="download" size={14} /> CSV
        </button>
      </SectionTitle>

      <div className="flex flex-wrap items-center gap-3">
        <SearchBox id="part-search" value={q} onChange={setQ} placeholder="Search pseudonym, name, session ID, phone, field, school…" />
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
                <p className="truncate text-xs text-lilac">
                  {p.field || "—"} · {p.academicYear || "—"} · {p.affiliation === "extern" ? `Extern (${p.school ?? "—"})` : "Intern"}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-lilac">
                  <InlineCategorySelect participantId={p.id} category={p.category} label={p.pseudonym ?? p.fullName} act={act} />
                  <span>
                    {p.draft ? `${p.draft.pixels} px, ${p.draft.layers} layer${p.draft.layers > 1 ? "s" : ""}, ${fmtTime(p.draft.updatedAt)}` : "no drawing"}
                    {p.submissionNumber !== null ? ` · submitted #${p.submissionNumber}` : ""}
                    {p.votedFor !== null ? ` · voted #${p.votedFor}` : ""}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <RowButton icon="rename" label="Edit info" onClick={() => setEditing(fromParticipant(p))} />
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

      <PersonEditDialog editing={editing} onClose={() => setEditing(null)} onSaved={(msg) => act(() => undefined, msg)} />
    </div>
  );
}
