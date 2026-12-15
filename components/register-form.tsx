"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, register } from "@/lib/api";
import { useLiveState } from "@/lib/use-live";
import { sanitizePhoneInput } from "@/lib/phone";
import { ACADEMIC_YEARS, parseRegistration, type FieldErrors } from "@/lib/validate";
import { PixelIcon } from "./pixel-icon";

type Values = {
  fullName: string;
  phone: string;
  field: string;
  academicYear: string;
  affiliation: "" | "intern" | "extern";
  school: string;
};

const EMPTY: Values = { fullName: "", phone: "", field: "", academicYear: "", affiliation: "", school: "" };

/**
 * Registration desk form. After each successful registration the form resets
 * so the next person can register straight away.
 */
export function RegisterForm() {
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<{ name: string; at: number } | null>(null);
  const firstField = useRef<HTMLInputElement>(null);
  const live = useLiveState();

  useEffect(() => {
    if (!success) return;
    const t = setTimeout(() => setSuccess(null), 6000);
    return () => clearTimeout(t);
  }, [success]);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Honeypot: people never see this field; naive bots fill it in.
    const website = String(new FormData(e.currentTarget).get("website") ?? "");
    setFormError(null);
    setSuccess(null);
    const local = parseRegistration(values);
    if (!local.value) {
      setErrors(local.errors);
      focusFirstError(local.errors);
      return;
    }
    setBusy(true);
    try {
      const { firstName } = await register(website ? { ...values, website } : values);
      setValues(EMPTY);
      setErrors({});
      setSuccess((prev) => ({ name: firstName, at: (prev?.at ?? 0) + 1 }));
      firstField.current?.focus();
    } catch (err) {
      if (err instanceof ApiError && err.fields) {
        setErrors(err.fields);
        focusFirstError(err.fields);
      } else {
        setFormError(err instanceof Error ? err.message : "Registration failed. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  function focusFirstError(errs: FieldErrors) {
    const order: (keyof Values)[] = ["fullName", "phone", "field", "academicYear", "affiliation", "school"];
    const key = order.find((k) => errs[k]);
    if (key) document.getElementById(`reg-${key}`)?.focus();
  }

  const err = (key: keyof Values) =>
    errors[key] ? (
      <p id={`reg-${key}-error`} className="field-error">
        {errors[key]}
      </p>
    ) : null;

  const aria = (key: keyof Values) => ({
    "aria-invalid": !!errors[key],
    "aria-describedby": errors[key] ? `reg-${key}-error` : undefined,
  });

  // Registration can be closed by the administrator.
  if (live && !live.registrationOpen) {
    return (
      <section className="panel pop-in w-full max-w-xl" aria-labelledby="reg-closed">
        <div className="panel-header">
          <PixelIcon name="lock" size={18} />
          <h2 id="reg-closed">Registration closed</h2>
        </div>
        <p className="p-6 text-center leading-relaxed">
          Registration is closed for now. Please see the Pixel Lab team at the welcome desk.
        </p>
      </section>
    );
  }

  return (
    <section className="panel pop-in w-full max-w-xl" aria-labelledby="reg-title">
      <div className="panel-header">
        <PixelIcon name="star" size={18} />
        <h2 id="reg-title">Workshop registration</h2>
      </div>

      <div aria-live="polite">
        {success && (
          <div
            key={success.at}
            className="pop-in flex items-center gap-3 border-b-4 border-ink bg-success px-5 py-3 font-semibold text-ink"
          >
            <PixelIcon name="check" size={22} />
            <span>
              {success.name} is registered! They can now enter Pixel Lab with their phone number.
            </span>
          </div>
        )}
      </div>

      <form onSubmit={onSubmit} noValidate className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <div aria-hidden="true" className="pointer-events-none absolute -left-[9999px] h-px w-px overflow-hidden opacity-0">
          <label htmlFor="reg-website">Website (leave empty)</label>
          <input id="reg-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="reg-fullName" className="label">
            Full name
          </label>
          <input
            ref={firstField}
            id="reg-fullName"
            className="input"
            autoComplete="name"
            placeholder="First and last name"
            value={values.fullName}
            onChange={(e) => set("fullName", e.target.value)}
            {...aria("fullName")}
          />
          {err("fullName")}
        </div>

        <div>
          <label htmlFor="reg-phone" className="label">
            Phone number
          </label>
          <input
            id="reg-phone"
            className="input font-mono tracking-wider"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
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
          <label htmlFor="reg-field" className="label">
            Field
          </label>
          <input
            id="reg-field"
            className="input"
            placeholder="e.g. Computer Science"
            value={values.field}
            onChange={(e) => set("field", e.target.value)}
            {...aria("field")}
          />
          {err("field")}
        </div>

        <div>
          <label htmlFor="reg-academicYear" className="label">
            Academic year
          </label>
          <select
            id="reg-academicYear"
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
          <div className="grid grid-cols-2 gap-3" role="radiogroup">
            {(["intern", "extern"] as const).map((a, i) => (
              <label key={a} className="choice">
                <input
                  id={i === 0 ? "reg-affiliation" : undefined}
                  type="radio"
                  name="affiliation"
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
          <div className="pop-in border-l-4 border-violet pl-3 sm:col-span-2">
            <label htmlFor="reg-school" className="label">
              Which school do you come from?
            </label>
            <input
              id="reg-school"
              className="input"
              autoComplete="organization"
              placeholder="Name of your school"
              value={values.school}
              onChange={(e) => set("school", e.target.value)}
              {...aria("school")}
            />
            {err("school")}
          </div>
        )}

        {formError && (
          <p className="field-error sm:col-span-2" role="alert">
            {formError}
          </p>
        )}

        <div className="pt-1 sm:col-span-2">
          <button type="submit" className="btn btn-primary btn-lg w-full" disabled={busy}>
            {busy ? "Registering…" : "Register"}
          </button>
        </div>
      </form>
    </section>
  );
}
