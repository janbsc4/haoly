import { useEffect, useId, useState, type ReactNode } from "react";

import { formatReminderHour } from "../../shared/reminderHour";
import { requestNativeInstall, type InstallKind } from "../lib/homeScreen";
import {
  changeReminderHour,
  disableReminders,
  enableReminders,
  type EnableResult,
} from "../lib/reminders";
import { storedReminderFrequency, storedReminderHour } from "../lib/remindersSupport";
import { studyPromptMessages } from "../lib/studyPromptMessages";
import type { StudyPrompt } from "../lib/studyPrompts";
import type { Locale } from "../types";
import { AppIcon } from "./AppIcon";
import { Modal } from "./Modal";
import "../styles/study-prompts.css";

type Frequency = "daily" | "weekly";

interface BannerProps {
  prompt: StudyPrompt;
  locale: Locale;
  installKind: InstallKind;
  onClose: (prompt: StudyPrompt) => void;
  onShowInstallSteps: () => void;
  onSignIn: () => void;
  onOpenReminderSettings: () => void;
}

/** A quiet in-flow invitation above the card. It never takes focus; its live region announces it politely. */
export function PromptBanner({ prompt, locale, installKind, onClose, onShowInstallSteps, onSignIn, onOpenReminderSettings }: BannerProps) {
  // The live region exists before its text does, so screen readers announce the arrival.
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setRevealed(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const closeLabel = studyPromptMessages[locale][prompt].close;

  return (
    <div className="study-prompt" role="status" aria-live="polite" data-study-prompt={prompt}>
      {revealed ? (
        prompt === "account" ? (
          <AccountInvitation locale={locale} onClose={() => onClose("account")} onSignIn={onSignIn} closeLabel={closeLabel} />
        ) : prompt === "install" ? (
          <InstallInvitation
            locale={locale}
            installKind={installKind}
            onClose={() => onClose("install")}
            onShowSteps={() => {
              onShowInstallSteps();
              onClose("install");
            }}
            closeLabel={closeLabel}
          />
        ) : (
          <ReminderQuestion
            locale={locale}
            onClose={() => onClose("reminders")}
            onOpenSettings={onOpenReminderSettings}
            closeLabel={closeLabel}
          />
        )
      ) : null}
    </div>
  );
}

function CloseButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="study-prompt__close" aria-label={label} onClick={onClick}>
      <AppIcon name="close" />
    </button>
  );
}

/** Stays open until the learner signs in or closes it, so cancelling the sign-in dialog loses nothing. */
function AccountInvitation({ locale, onClose, onSignIn, closeLabel }: {
  locale: Locale;
  onClose: () => void;
  onSignIn: () => void;
  closeLabel: string;
}) {
  const copy = studyPromptMessages[locale].account;
  return (
    <section className="study-prompt__card study-prompt__card--stacked" aria-labelledby="study-prompt-title">
      <div className="study-prompt__text">
        <strong id="study-prompt-title">{copy.title}</strong>
        <span>{copy.body}</span>
      </div>
      <div className="study-prompt__actions">
        <button type="button" className="button button-small button-primary" aria-haspopup="dialog" onClick={onSignIn}>
          {copy.signIn}
        </button>
      </div>
      <CloseButton label={closeLabel} onClick={onClose} />
    </section>
  );
}

function InstallInvitation({
  locale, installKind, onClose, onShowSteps, closeLabel,
}: {
  locale: Locale;
  installKind: InstallKind;
  onClose: () => void;
  onShowSteps: () => void;
  closeLabel: string;
}) {
  const copy = studyPromptMessages[locale].install;
  const native = installKind === "native";
  return (
    <section className="study-prompt__card" aria-labelledby="study-prompt-title">
      <img src={`${import.meta.env.BASE_URL}haoly-mark.png`} alt="" width="36" height="36" />
      <div className="study-prompt__text">
        <strong id="study-prompt-title">{copy.title}</strong>
        <span>{copy.body}</span>
      </div>
      <button
        type="button"
        className="button button-small button-primary"
        aria-haspopup={native ? undefined : "dialog"}
        onClick={() => {
          if (!native) {
            onShowSteps();
            return;
          }
          // The browser only opens its window from a tap, so this call stays inside the click.
          void requestNativeInstall().then(onClose);
        }}
      >
        {native ? copy.nativeButton : copy.stepsButton}
      </button>
      <CloseButton label={closeLabel} onClick={onClose} />
    </section>
  );
}

/** What to say once reminders are on. After a test notification it adds the first reminder's day. */
function enabledMessage(locale: Locale, frequency: Frequency, hour: number, nextReminderAt: number | null): string {
  const copy = studyPromptMessages[locale].reminders;
  const enabled = copy.enabled(frequency, formatReminderHour(hour));
  if (nextReminderAt === null) return enabled;
  const day = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(nextReminderAt);
  return `${enabled} ${copy.testSent(day)}`;
}

type ReminderOutcome = "idle" | "saving" | EnableResult | "never";

function ReminderQuestion({ locale, onClose, onOpenSettings, closeLabel }: {
  locale: Locale;
  onClose: () => void;
  onOpenSettings: () => void;
  closeLabel: string;
}) {
  const copy = studyPromptMessages[locale].reminders;
  const [outcome, setOutcome] = useState<ReminderOutcome>("idle");
  const [chosen, setChosen] = useState<Frequency | null>(null);
  const [nextReminderAt, setNextReminderAt] = useState<number | null>(null);
  const hour = storedReminderHour();
  const canChoose = outcome === "idle" || outcome === "failed" || outcome === "refused";

  const choose = (frequency: Frequency) => {
    setChosen(frequency);
    setOutcome("saving");
    // enableReminders asks for permission before its first await, so it runs inside this click.
    void enableReminders(frequency).then((enabling) => {
      setNextReminderAt(enabling.nextReminderAt);
      if (enabling.result === "dismissed") onClose();
      else setOutcome(enabling.result);
    });
  };

  const message =
    outcome === "enabled" && chosen ? enabledMessage(locale, chosen, hour, nextReminderAt)
      : outcome === "denied" ? copy.denied
        : outcome === "failed" ? copy.failed
          : outcome === "refused" ? copy.refused
            : outcome === "saving" ? copy.saving
              : null;

  return (
    <section className="study-prompt__card study-prompt__card--stacked" aria-labelledby="study-prompt-title">
      <div className="study-prompt__text">
        <strong id="study-prompt-title">{copy.title}</strong>
        <span>
          {message ?? copy.body(formatReminderHour(hour))}
          {/* Inline in the sentence, both while asking and after confirming. */}
          {canChoose || outcome === "enabled" ? (
            <>
              {" "}
              <button type="button" className="study-prompt__link" aria-haspopup="dialog" onClick={onOpenSettings}>
                {copy.changeTime}
              </button>
            </>
          ) : null}
        </span>
      </div>
      {canChoose ? (
        <div className="study-prompt__actions">
          <button type="button" className="button button-small button-primary" onClick={() => choose("daily")}>
            {outcome !== "idle" && chosen === "daily" ? copy.retry : copy.daily}
          </button>
          <button type="button" className="button button-small button-secondary" onClick={() => choose("weekly")}>
            {outcome !== "idle" && chosen === "weekly" ? copy.retry : copy.weekly}
          </button>
          <button type="button" className="text-button" onClick={onClose}>{copy.never}</button>
        </div>
      ) : null}
      <CloseButton label={closeLabel} onClick={onClose} />
    </section>
  );
}

// ---- dialogs ---------------------------------------------------------------------------------

export type PromptDialogKind = "install" | "reminders";

interface DialogsProps {
  dialog: PromptDialogKind | null;
  locale: Locale;
  installKind: InstallKind;
  signedIn: boolean;
  /** Cards a guest has studied here, which an installed iPhone app would not see; 0 when signed in. */
  guestCardCount: number;
  onClose: () => void;
  onSignIn: () => void;
  /** The learner chose from the account menu, so the study-screen question is no longer needed. */
  onRemindersHandled: () => void;
}

export function PromptDialogs({ dialog, locale, installKind, signedIn, guestCardCount, onClose, onSignIn, onRemindersHandled }: DialogsProps) {
  if (dialog === "install") {
    return <InstallStepsDialog locale={locale} installKind={installKind} signedIn={signedIn} guestCardCount={guestCardCount} onClose={onClose} onSignIn={onSignIn} />;
  }
  if (dialog === "reminders") {
    return <ReminderSettingsDialog locale={locale} onClose={onClose} onHandled={onRemindersHandled} />;
  }
  return null;
}

function DialogShell({ className, title, titleId, onClose, children }: {
  className: string;
  title: string;
  titleId: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal className={`prompt-dialog ${className}`} labelledBy={titleId} onDismiss={onClose}>
      <h2 id={titleId}>{title}</h2>
      {children}
    </Modal>
  );
}

/** From here on a guest has enough to lose that the install steps wait behind a warning. */
export const GUEST_WARNING_CARDS = 20;

function InstallStepsDialog({ locale, installKind, signedIn, guestCardCount, onClose, onSignIn }: {
  locale: Locale;
  installKind: InstallKind;
  signedIn: boolean;
  guestCardCount: number;
  onClose: () => void;
  onSignIn: () => void;
}) {
  const copy = studyPromptMessages[locale].install;
  const titleId = useId();
  // Installed iPhone and iPad apps keep their own storage, so progress only follows through an account.
  const ios = installKind === "ios";
  const [continued, setContinued] = useState(false);

  if (ios && guestCardCount >= GUEST_WARNING_CARDS && !continued) {
    return (
      <DialogShell className="install-dialog" title={copy.ios.guestTitle} titleId={titleId} onClose={onClose}>
        <p>{copy.ios.guestWarning(guestCardCount)}</p>
        <div className="prompt-dialog__actions">
          <button type="button" className="button button-primary" onClick={onSignIn}>{copy.ios.signInFirst}</button>
          <button type="button" className="text-button" onClick={() => setContinued(true)}>{copy.ios.continueAnyway}</button>
        </div>
      </DialogShell>
    );
  }

  const steps = ios ? copy.ios.steps : copy.android.steps;
  const icons = ios ? [<PageMenuIcon key="l" />, <ShareIcon key="s" />, <AddToHomeIcon key="a" />, <AddPill key="p" label={locale === "es" ? "Añadir" : "Add"} />]
    : [<MenuDotsIcon key="m" />, <AddToHomeIcon key="a" />, <CheckIcon key="c" />];
  return (
    <DialogShell className="install-dialog" title={copy.dialogTitle} titleId={titleId} onClose={onClose}>
      {ios && signedIn ? <p className="prompt-dialog__note">{copy.ios.signedInBody}</p> : null}
      <ol className="install-steps">
        {steps.map((step, index) => (
          <li key={step}>
            <span className="install-steps__icon" aria-hidden="true">{icons[index]}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      {ios ? <p className="prompt-dialog__hint">{copy.ios.shareNote}</p> : null}
      {ios && guestCardCount > 0 && !continued ? (
        <p className="prompt-dialog__note">
          {copy.ios.guestNote}{" "}
          <button type="button" className="text-button" onClick={onSignIn}>{copy.ios.guestSignIn}</button>
        </p>
      ) : null}
      <div className="prompt-dialog__actions">
        <button type="button" className="button button-primary" onClick={onClose}>{copy.done}</button>
      </div>
    </DialogShell>
  );
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function ReminderSettingsDialog({ locale, onClose, onHandled }: { locale: Locale; onClose: () => void; onHandled: () => void }) {
  const copy = studyPromptMessages[locale].reminders;
  const titleId = useId();
  const timeId = useId();
  const [selected, setSelected] = useState<Frequency | "off">(() => storedReminderFrequency() ?? "off");
  // The hour the Worker has, and the one in the picker. Only Save or a frequency sends the picker's.
  const [savedHour, setSavedHour] = useState(storedReminderHour);
  const [hour, setHour] = useState(savedHour);
  const [status, setStatus] = useState<"idle" | "saving" | "enabled" | "disabled" | "denied" | "failed" | "refused" | "time-failed">("idle");
  const [nextReminderAt, setNextReminderAt] = useState<number | null>(null);
  const blocked = typeof Notification !== "undefined" && Notification.permission === "denied" && selected === "off";

  const choose = (choice: Frequency | "off") => {
    if (choice === selected && status !== "failed") return;
    setStatus("saving");
    onHandled();
    if (choice === "off") {
      void disableReminders().then(() => {
        setSelected("off");
        setStatus("disabled");
      });
      return;
    }
    // Asked inside this click, before any await, as browsers require.
    void enableReminders(choice, hour).then((enabling) => {
      const { result } = enabling;
      setNextReminderAt(enabling.nextReminderAt);
      if (result === "enabled") {
        setSelected(choice);
        setSavedHour(hour);
        setStatus("enabled");
      } else {
        // A refused device was removed, even if reminders were on before.
        if (result === "refused") setSelected("off");
        setStatus(result === "dismissed" ? "idle" : result);
      }
    });
  };

  // One request per confirmed change: the Worker allows only a few writes per network a day.
  const saveTime = () => {
    setStatus("saving");
    onHandled();
    void changeReminderHour(hour).then((result) => {
      if (result === "saved") {
        setSavedHour(hour);
        setNextReminderAt(null);
        setStatus("enabled");
      } else {
        setStatus(result === "denied" ? "denied" : "time-failed");
      }
    });
  };

  const message =
    status === "enabled" && selected !== "off" ? enabledMessage(locale, selected, savedHour, nextReminderAt)
      : status === "disabled" ? copy.disabled
        : status === "denied" || blocked ? copy.denied
          : status === "failed" ? copy.failed
            : status === "refused" ? copy.refused
              : status === "time-failed" ? copy.timeFailed
                : status === "saving" ? copy.saving
                  : null;
  const options: Array<[Frequency | "off", string]> = [["daily", copy.daily], ["weekly", copy.weekly], ["off", copy.off]];

  return (
    <DialogShell className="reminders-dialog" title={copy.dialogTitle} titleId={titleId} onClose={onClose}>
      <p>{copy.dialogBody}</p>
      <div className="reminder-options" role="group" aria-label={copy.dialogTitle}>
        {options.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={selected === value}
            disabled={status === "saving"}
            className="reminder-option"
            onClick={() => choose(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {blocked ? null : (
        <div className="reminder-time">
          <label htmlFor={timeId}>{copy.timeLabel}</label>
          <div className="reminder-time__row">
            <select
              id={timeId}
              value={hour}
              disabled={status === "saving"}
              onChange={(event) => setHour(Number(event.target.value))}
            >
              {HOURS.map((value) => (
                <option key={value} value={value}>{formatReminderHour(value)}</option>
              ))}
            </select>
            {selected === "off" ? null : (
              <button
                type="button"
                className="button button-secondary"
                disabled={hour === savedHour || status === "saving"}
                onClick={saveTime}
              >
                {copy.saveTime}
              </button>
            )}
          </div>
        </div>
      )}
      <p className="prompt-dialog__status" role="status" aria-live="polite">{message}</p>
      <div className="prompt-dialog__actions">
        <button type="button" className="button button-primary" onClick={onClose}>{studyPromptMessages[locale].install.done}</button>
      </div>
    </DialogShell>
  );
}

// ---- small illustrations ---------------------------------------------------------------------

const icon = { width: 28, height: 28, viewBox: "0 0 28 28", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** Safari's page menu on iOS 27: a small block above two lines. */
function PageMenuIcon() {
  return <svg {...icon}><rect x="5" y="5.5" width="9" height="6" rx="1.5" fill="currentColor" /><path d="M5 16.5h18M5 22h12" /></svg>;
}
function ShareIcon() {
  return <svg {...icon}><path d="M14 18V4M9.5 8.5 14 4l4.5 4.5" /><path d="M9 12H7a1.5 1.5 0 0 0-1.5 1.5v9A1.5 1.5 0 0 0 7 24h14a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 21 12h-2" /></svg>;
}
function AddToHomeIcon() {
  return <svg {...icon}><rect x="4.5" y="4.5" width="19" height="19" rx="4.5" /><path d="M14 9.5v9M9.5 14h9" /></svg>;
}
function MenuDotsIcon() {
  return <svg {...icon}><circle cx="14" cy="7" r="1.4" fill="currentColor" /><circle cx="14" cy="14" r="1.4" fill="currentColor" /><circle cx="14" cy="21" r="1.4" fill="currentColor" /></svg>;
}
function CheckIcon() {
  return <svg {...icon}><circle cx="14" cy="14" r="10" /><path d="m9.5 14.2 3.2 3.2 5.8-6.4" /></svg>;
}
function AddPill({ label }: { label: string }) {
  return <span className="install-steps__pill">{label}</span>;
}
