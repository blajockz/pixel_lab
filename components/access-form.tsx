"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ApiError, access, getMe, signOut, type Me } from "@/lib/api";
import { normalizePhone, PHONE_ERROR, sanitizePhoneInput } from "@/lib/phone";
import { useLiveState } from "@/lib/use-live";
import { PixelIcon } from "./pixel-icon";

/** Phone check-in: only numbers registered beforehand can enter the studio. */
export function AccessForm() {
  const router = useRouter();
  const inputId = useId();
  const errorId = useId();
  const phoneRef = useRef<HTMLInputElement>(null);
  const live = useLiveState();
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notRegistered, setNotRegistered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  useEffect(() => {
    getMe().then(setMe, () => setMe(null));
    router.prefetch("/studio");
  }, [router]);

  const paused = !!live?.maintenance.on;
  const checkInClosed = live ? !live.checkInOpen : false;

  useEffect(() => {
    if (me === null && !paused && !checkInClosed) phoneRef.current?.focus();
  }, [me, paused, checkInClosed]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotRegistered(false);
    if (!normalizePhone(phone)) {
      setError(PHONE_ERROR);
      return;
    }
    setBusy(true);
    try {
      await access(phone);
      router.push("/studio");
    } catch (err) {
      const apiError = err instanceof ApiError ? err : null;
      setNotRegistered(apiError?.status === 404);
      setError(apiError?.message ?? "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  return (
    <section className="panel pop-in w-full max-w-md" aria-labelledby={`${inputId}-title`}>
      <div className="panel-header">
        <PixelIcon name="user" size={18} />
        <h2 id={`${inputId}-title`}>Player check-in</h2>
      </div>

      {paused ? (
        <div className="space-y-3 p-5 text-center sm:p-6" role="status">
          <p className="font-pixel text-xl font-bold">Studio paused</p>
          <p className="text-[0.95rem] leading-relaxed">{live?.maintenance.message}</p>
        </div>
      ) : me ? (
        <div className="space-y-4 p-5 sm:p-6">
          <p className="text-[0.95rem] leading-relaxed">
            Welcome back
            {me.participant.pseudonym ? (
              <>
                , <strong>{me.participant.pseudonym}</strong>
              </>
            ) : null}
            ! Your session <span className="badge">{me.participant.sessionCode}</span> is still open on this device.
          </p>
          <button type="button" className="btn btn-primary w-full" onClick={() => router.push("/studio")}>
            Continue
          </button>
          <button
            type="button"
            className="w-full text-center text-sm font-semibold text-violet-deep underline underline-offset-4"
            onClick={async () => {
              await signOut();
              setMe(null);
            }}
          >
            Not you? Use another phone number
          </button>
        </div>
      ) : checkInClosed ? (
        <div className="space-y-3 p-5 text-center sm:p-6" role="status">
          <p className="font-pixel text-xl font-bold">Check-in closed</p>
          <p className="text-[0.95rem] leading-relaxed">
            Check-in is closed for now. Please wait for the Pixel Lab team.
          </p>
        </div>
      ) : (
        <form onSubmit={onSubmit} noValidate className="space-y-4 p-5 sm:p-6">
          <p className="text-[0.95rem] leading-relaxed">
            Enter the phone number you used to register for the workshop.
          </p>
          <div>
            <label htmlFor={inputId} className="label">
              Phone number
            </label>
            <input
              ref={phoneRef}
              id={inputId}
              className="input font-mono tracking-wider"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={10}
              pattern="0[67][0-9]{8}"
              placeholder="0612345678"
              value={phone}
              onChange={(e) => setPhone(sanitizePhoneInput(e.target.value))}
              aria-invalid={!!error}
              aria-describedby={error ? errorId : undefined}
              disabled={me === undefined}
            />
            {error && (
              <p id={errorId} className="field-error" role="alert">
                {error}
              </p>
            )}
            {notRegistered && (
              <p className="mt-2 border-2 border-dashed border-ink bg-cream-2 px-3 py-2 text-sm">
                Not registered yet? Go to the <strong>welcome desk</strong>: the team will register you in a minute.
              </p>
            )}
          </div>
          <button type="submit" className="btn btn-primary w-full" disabled={busy || me === undefined}>
            {busy ? "Checking…" : "Enter the lab"}
          </button>
        </form>
      )}
    </section>
  );
}
