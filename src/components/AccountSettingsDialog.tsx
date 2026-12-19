import { useEffect, useRef, useState, type SyntheticEvent, type RefObject } from "react";
import type { User } from "firebase/auth";

import { useAuthAction } from "../hooks/useAuthAction";
import type { DeleteAccountResult } from "../hooks/useProgressSync";
import {
  addPassword,
  changePassword,
  connectGoogle,
  hasGoogle,
  hasPassword,
  needsRecentSignIn,
  reauthenticateWithGoogle,
  reauthenticateWithPassword,
  reloadCurrentUser,
  resendVerification,
} from "../lib/accountAuth";
import { accountMessages } from "../lib/accountMessages";
import { privacyUrl } from "../lib/locale";
import type { Locale } from "../types";
import { Modal } from "./Modal";
import "../styles/account.css";

interface Props {
  user: User;
  locale: Locale;
  deleteAccount: () => Promise<DeleteAccountResult>;
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}

type SettingSection = "password" | "google";

function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  disabled,
  describedBy,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  disabled: boolean;
  describedBy?: string;
}) {
  return (
    <label className="auth-field">
      {label}
      <input
        type="password"
        autoComplete={autoComplete}
        required
        minLength={autoComplete === "new-password" ? 6 : undefined}
        value={value}
        disabled={disabled}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export default function AccountSettingsDialog({
  user,
  locale,
  deleteAccount,
  onClose,
  returnFocus,
}: Props) {
  const copy = accountMessages[locale];
  const m = copy.settings;
  // The user object is mutated in place by reload and linking; this re-renders from it.
  const [, setRefreshes] = useState(0);
  const refresh = () => setRefreshes((count) => count + 1);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [addedPassword, setAddedPassword] = useState("");
  const [reauthPassword, setReauthPassword] = useState("");
  const [done, setDone] = useState<string | null>(null);
  // Results show in the section they belong to; the dialog scrolls, so elsewhere they go unseen.
  const [lastSection, setLastSection] = useState<SettingSection>("password");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // What to run again once the learner has signed in afresh.
  const [reauth, setReauth] = useState<{ retry: () => Promise<void> } | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);
  const [deleteFailure, setDeleteFailure] = useState<string | null>(null);

  const action = useAuthAction();
  const resend = useAuthAction();
  const reauthAction = useAuthAction();
  const reauthHeading = useRef<HTMLHeadingElement>(null);

  // Verifying the email happens in another tab or app, so look again when the learner comes back.
  useEffect(() => {
    const reload = () => void reloadCurrentUser().then(refresh, () => undefined);
    reload();
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, []);

  useEffect(() => {
    if (reauth) reauthHeading.current?.focus();
  }, [reauth]);

  /** Runs a request, asking to sign in again first when Firebase says the sign-in is too old. */
  async function guarded(request: () => Promise<void>, success: string): Promise<boolean> {
    try {
      await request();
    } catch (error) {
      if (!needsRecentSignIn(error)) throw error;
      setReauth({ retry: async () => void (await guarded(request, success)) });
      return false;
    }
    refresh();
    setDone(success);
    return true;
  }

  async function runSetting(section: SettingSection, request: () => Promise<void>, success: string) {
    setLastSection(section);
    setDone(null);
    let finished = false;
    await action.run(async () => {
      finished = await guarded(request, success);
    });
    return finished;
  }

  async function handleChangePassword(event: SyntheticEvent) {
    event.preventDefault();
    if (await runSetting("password", () => changePassword(currentPassword, newPassword), m.password.done)) {
      setCurrentPassword("");
      setNewPassword("");
    }
  }

  async function handleAddPassword(event: SyntheticEvent) {
    event.preventDefault();
    if (await runSetting("password", () => addPassword(addedPassword), m.addPassword.done)) {
      setAddedPassword("");
    }
  }

  async function handleDelete() {
    setDone(null);
    setDeleteFailure(null);
    const result = await deleteAccount();
    if (result === "needs-recent-sign-in") {
      setReauth({ retry: handleDelete });
    } else if (result === "failed" || result === "incomplete") {
      setDeleteFailure(m.delete[result]);
    } else {
      onClose();
    }
  }

  async function finishReauth(request: () => Promise<void>) {
    if (!(await reauthAction.run(request))) return;
    const retry = reauth?.retry;
    setReauth(null);
    setReauthPassword("");
    if (retry) await action.run(retry);
  }

  async function handleResend() {
    setVerificationSent(false);
    if (await resend.run(() => resendVerification(locale))) setVerificationSent(true);
  }

  const password = hasPassword(user);
  const google = hasGoogle(user);
  const actionError = action.errorKey ? copy.errors[action.errorKey] : null;
  const outcome = (section: SettingSection) => {
    if (section !== lastSection) return null;
    if (actionError) return <p id="account-error" className="auth-error" role="alert">{actionError}</p>;
    return done ? <p className="auth-status" role="status">{done}</p> : null;
  };

  return (
    <Modal
      className="login-dialog account-dialog"
      labelledBy="account-settings-title"
      onDismiss={onClose}
      returnFocus={returnFocus}
    >
      {reauth ? (
        <>
          <h2 id="account-settings-title" ref={reauthHeading} tabIndex={-1}>{m.reauth.title}</h2>
          {password ? (
            <form
              className="auth-form"
              onSubmit={(event) => {
                event.preventDefault();
                void finishReauth(() => reauthenticateWithPassword(reauthPassword));
              }}
            >
              <p>{m.reauth.passwordBody}</p>
              <PasswordField
                label={m.reauth.password}
                value={reauthPassword}
                onChange={setReauthPassword}
                autoComplete="current-password"
                disabled={reauthAction.pending}
                describedBy={reauthAction.errorKey ? "reauth-error" : undefined}
              />
              <button type="submit" className="button button-ink" disabled={reauthAction.pending}>
                {m.reauth.confirm}
              </button>
            </form>
          ) : null}
          {google ? (
            <div className="account-section">
              {!password ? <p>{m.reauth.googleBody}</p> : null}
              <button
                type="button"
                className="button google-button"
                disabled={reauthAction.pending}
                onClick={() => void finishReauth(reauthenticateWithGoogle)}
              >
                <span aria-hidden="true">G</span> {m.reauth.google}
              </button>
            </div>
          ) : null}
          {reauthAction.errorKey ? (
            <p id="reauth-error" className="auth-error" role="alert">
              {copy.errors[reauthAction.errorKey]}
            </p>
          ) : null}
          <button type="button" className="text-button" onClick={() => setReauth(null)}>
            {m.reauth.cancel}
          </button>
        </>
      ) : confirmingDelete ? (
        <>
          <h2 id="account-settings-title">{m.delete.confirmTitle}</h2>
          <p>{m.delete.confirmBody}</p>
          {deleteFailure ? (
            <p className="auth-error" role="alert">{deleteFailure}</p>
          ) : null}
          <div className="account-actions">
            <button
              type="button"
              className="button button-danger"
              disabled={action.pending}
              onClick={() => void action.run(handleDelete)}
            >
              {action.pending ? m.delete.working : m.delete.confirm}
            </button>
            <button
              type="button"
              className="button"
              disabled={action.pending}
              onClick={() => setConfirmingDelete(false)}
            >
              {m.delete.keep}
            </button>
          </div>
        </>
      ) : (
        <>
          <h2 id="account-settings-title">{m.title}</h2>

          <section className="account-section" aria-labelledby="account-email-heading">
            <h3 id="account-email-heading">{m.emailHeading}</h3>
            <p><strong>{user.email}</strong></p>
            {password ? (
              user.emailVerified ? (
                <p className="auth-status" role="status">{m.verified}</p>
              ) : (
                <>
                  <p>{m.unverified}</p>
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
                </>
              )
            ) : null}
          </section>

          {password ? (
            <form
              className="account-section"
              aria-labelledby="account-password-heading"
              onSubmit={(event) => void handleChangePassword(event)}
            >
              <h3 id="account-password-heading">{m.password.heading}</h3>
              <PasswordField
                label={m.password.current}
                value={currentPassword}
                onChange={setCurrentPassword}
                autoComplete="current-password"
                disabled={action.pending}
                describedBy={actionError && lastSection === "password" ? "account-error" : undefined}
              />
              <PasswordField
                label={m.password.next}
                value={newPassword}
                onChange={setNewPassword}
                autoComplete="new-password"
                disabled={action.pending}
                describedBy={actionError && lastSection === "password" ? "account-error" : undefined}
              />
              <button type="submit" className="button button-ink" disabled={action.pending}>
                {m.password.submit}
              </button>
              {outcome("password")}
            </form>
          ) : google ? (
            <form
              className="account-section"
              aria-labelledby="account-add-password-heading"
              onSubmit={(event) => void handleAddPassword(event)}
            >
              <h3 id="account-add-password-heading">{m.addPassword.heading}</h3>
              <p>{m.addPassword.body}</p>
              <PasswordField
                label={m.password.next}
                value={addedPassword}
                onChange={setAddedPassword}
                autoComplete="new-password"
                disabled={action.pending}
                describedBy={actionError && lastSection === "password" ? "account-error" : undefined}
              />
              <button type="submit" className="button button-ink" disabled={action.pending}>
                {m.addPassword.submit}
              </button>
              {outcome("password")}
            </form>
          ) : null}

          <section className="account-section" aria-labelledby="account-google-heading">
            <h3 id="account-google-heading">{m.google.heading}</h3>
            {google ? (
              <p>{m.google.connected}</p>
            ) : (
              <>
                <p>{m.google.body}</p>
                <div className="account-actions">
                  <button
                    type="button"
                    className="button google-button"
                    disabled={action.pending}
                    onClick={() => void runSetting("google", connectGoogle, m.google.done)}
                  >
                    <span aria-hidden="true">G</span> {m.google.connect}
                  </button>
                </div>
              </>
            )}
            {outcome("google")}
          </section>

          <section className="account-section" aria-labelledby="account-delete-heading">
            <h3 id="account-delete-heading">{m.delete.heading}</h3>
            <p>{m.delete.body}</p>
            <div className="account-actions">
              <button
                type="button"
                className="button button-danger"
                onClick={() => {
                  action.clearError();
                  setDone(null);
                  setConfirmingDelete(true);
                }}
              >
                {m.delete.button}
              </button>
            </div>
          </section>

          <p className="auth-privacy">
            <a href={privacyUrl(locale)} target="_blank" rel="noopener">{m.privacy}</a>
          </p>
          <button type="button" className="text-button" onClick={onClose}>{m.closeLabel}</button>
        </>
      )}
    </Modal>
  );
}
