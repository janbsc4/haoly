import { useEffect, useRef, useState, type SyntheticEvent, type RefObject } from "react";

import { useAuthAction } from "../hooks/useAuthAction";
import {
  resendVerification,
  sendPasswordReset,
  signInWithEmail,
  signUpWithEmail,
} from "../lib/accountAuth";
import { accountMessages } from "../lib/accountMessages";
import { signInWithGuest, type GuestStudy } from "../lib/guestStudy";
import { hasStudied } from "../lib/learnerState";
import { localLearnerState } from "../lib/localLearnerState";
import { privacyUrl } from "../lib/locale";
import { messages } from "../lib/messages";
import type { Locale } from "../types";
import { Modal } from "./Modal";
import "../styles/account.css";

type Mode = "signIn" | "create" | "reset";

interface Props {
  locale: Locale;
  firebaseConfigured: boolean;
  firebaseReady: boolean;
  onGoogle: (guest: GuestStudy) => void;
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}

export default function SignInDialog({
  locale,
  firebaseConfigured,
  firebaseReady,
  onGoogle,
  onClose,
  returnFocus,
}: Props) {
  const copy = accountMessages[locale];
  const m = copy.signIn;
  const [mode, setMode] = useState<Mode>("signIn");
  const [guestStudied] = useState(() => hasStudied(localLearnerState.readGuest()));
  const [chosen, setChosen] = useState<GuestStudy>("join");
  // A new account has nothing that could be kept instead.
  const guest = mode === "signIn" ? chosen : "join";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resetSent, setResetSent] = useState(false);
  const [createdFor, setCreatedFor] = useState<string | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const modeChanged = useRef(false);
  const submit = useAuthAction();
  const resend = useAuthAction();

  // Focus follows the learner into the new form; the first render keeps Modal's default focus.
  useEffect(() => {
    if (modeChanged.current) emailRef.current?.focus();
  }, [mode]);

  function switchMode(next: Mode) {
    modeChanged.current = true;
    submit.clearError();
    setResetSent(false);
    setPassword("");
    setMode(next);
  }

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setResetSent(false);
    const address = email.trim();
    if (mode === "reset") {
      const sent = await submit.run(() => sendPasswordReset(address, locale));
      if (sent) setResetSent(true);
    } else if (mode === "create") {
      const created = await submit.run(async () => {
        await signInWithGuest(guest, () => signUpWithEmail(address, password, locale));
      });
      if (created) setCreatedFor(address);
    } else {
      const signedIn = await submit.run(async () => {
        await signInWithGuest(guest, () => signInWithEmail(address, password));
      });
      if (signedIn) onClose();
    }
  }

  async function handleResend() {
    setVerificationSent(false);
    if (await resend.run(() => resendVerification(locale))) setVerificationSent(true);
  }

  const errorId = "auth-error";
  const error = submit.errorKey ? copy.errors[submit.errorKey] : null;
  const describedBy = error ? errorId : undefined;
  const modeCopy = m.modes[mode];

  return (
    <Modal
      className="login-dialog"
      labelledBy="login-title"
      onDismiss={onClose}
      returnFocus={returnFocus}
    >
      {createdFor ? (
        <>
          <h2 id="login-title">{m.created.title}</h2>
          <p>{m.created.body}</p>
          <p>{m.created.verifyBody.replace("{email}", createdFor)}</p>
          <div className="account-actions">
            <button
              type="button"
              className="button"
              disabled={resend.pending}
              onClick={() => void handleResend()}
            >
              {copy.verification.resend}
            </button>
          </div>
          {verificationSent ? (
            <p className="auth-status" role="status">{copy.verification.sent}</p>
          ) : null}
          {resend.errorKey ? (
            <p className="auth-error" role="alert">{copy.errors[resend.errorKey]}</p>
          ) : null}
          <button type="button" className="button button-primary" onClick={onClose}>
            {m.created.done}
          </button>
        </>
      ) : (
        <>
          <h2 id="login-title">{messages[locale].login.title}</h2>
          <p>{messages[locale].login.body}</p>
          {firebaseConfigured ? (
            <>
              {guestStudied && mode !== "reset" ? <p>{m.guest.joins}</p> : null}
              {!guestStudied && mode === "signIn" ? <p>{m.guest.nothingHere}</p> : null}
              {guestStudied && mode === "signIn" ? (
                <fieldset className="guest-study" disabled={submit.pending}>
                  <legend>{m.guest.question}</legend>
                  {([
                    ["join", m.guest.join, m.guest.joinDetail],
                    ["discard", m.guest.discard, m.guest.discardDetail],
                  ] as const).map(([value, label, detail]) => (
                    <label key={value}>
                      <input
                        type="radio"
                        name="guest-study"
                        checked={chosen === value}
                        aria-describedby={`guest-study-${value}`}
                        onChange={() => setChosen(value)}
                      />
                      <span>
                        {label}
                        <small id={`guest-study-${value}`}>{detail}</small>
                      </span>
                    </label>
                  ))}
                </fieldset>
              ) : null}
              <button
                type="button"
                className="button button-primary google-button"
                disabled={!firebaseReady}
                onClick={() => onGoogle(guest)}
              >
                <span aria-hidden="true">G</span>{" "}
                {firebaseReady ? m.googleReady : m.googlePreparing}
              </button>
              <p className="auth-divider">{m.or}</p>
              <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
                <h3>{modeCopy.title}</h3>
                {mode === "reset" ? <p>{m.resetIntro}</p> : null}
                <label className="auth-field">
                  {m.email}
                  <input
                    ref={emailRef}
                    type="email"
                    name="email"
                    autoComplete="email"
                    required
                    value={email}
                    disabled={submit.pending}
                    aria-describedby={describedBy}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </label>
                {mode !== "reset" ? (
                  <label className="auth-field">
                    {mode === "create" ? m.newPassword : m.password}
                    <input
                      type="password"
                      name="password"
                      autoComplete={mode === "create" ? "new-password" : "current-password"}
                      required
                      minLength={mode === "create" ? 6 : undefined}
                      value={password}
                      disabled={submit.pending}
                      aria-describedby={describedBy}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </label>
                ) : null}
                {mode === "create" ? <p className="auth-hint">{m.passwordHint}</p> : null}
                {error ? (
                  <p id={errorId} className="auth-error" role="alert">{error}</p>
                ) : null}
                {resetSent ? (
                  <p className="auth-status" role="status">{m.resetSent}</p>
                ) : null}
                <button
                  type="submit"
                  className="button button-ink"
                  disabled={submit.pending}
                >
                  {submit.pending ? modeCopy.pending : modeCopy.submit}
                </button>
                {mode === "create" ? (
                  <p className="auth-privacy">
                    {m.privacy.before}
                    <a href={privacyUrl(locale)} target="_blank" rel="noopener">{m.privacy.link}</a>
                    {m.privacy.after}
                  </p>
                ) : null}
                <div className="auth-links">
                  {mode === "signIn" ? (
                    <>
                      <button type="button" className="text-button" onClick={() => switchMode("create")}>
                        {m.createAccount}
                      </button>
                      <button type="button" className="text-button" onClick={() => switchMode("reset")}>
                        {m.forgotPassword}
                      </button>
                    </>
                  ) : (
                    <button type="button" className="text-button" onClick={() => switchMode("signIn")}>
                      {mode === "create" ? m.haveAccount : m.backToSignIn}
                    </button>
                  )}
                </div>
              </form>
            </>
          ) : (
            <p className="config-note">{m.configNote}</p>
          )}
          <button type="button" className="text-button" onClick={onClose}>{m.notNow}</button>
        </>
      )}
    </Modal>
  );
}
