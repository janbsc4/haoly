import type { Locale } from "../types";

export interface StudyPromptMessages {
  install: {
    title: string;
    body: string;
    nativeButton: string;
    stepsButton: string;
    close: string;
    dialogTitle: string;
    done: string;
    ios: {
      steps: [string, string, string];
      shareNote: string;
      guestTitle: string;
      guestBody: string;
      signInFirst: string;
      continueAnyway: string;
      signedInBody: string;
    };
    android: { steps: [string, string, string] };
  };
  reminders: {
    title: string;
    body: string;
    daily: string;
    weekly: string;
    never: string;
    close: string;
    dialogTitle: string;
    dialogBody: string;
    off: string;
    saving: string;
    enabled: (frequency: "daily" | "weekly") => string;
    disabled: string;
    denied: string;
    failed: string;
    retry: string;
    permissionBlocked: string;
  };
}

export const studyPromptMessages: Record<Locale, StudyPromptMessages> = {
  es: {
    install: {
      title: "Ten Haoly en tu pantalla de inicio",
      body: "Ábrelo con un toque, como cualquier app.",
      nativeButton: "Instalar Haoly",
      stepsButton: "Ver cómo",
      close: "Cerrar sugerencia de instalación",
      dialogTitle: "Añade Haoly a tu pantalla de inicio",
      done: "Entendido",
      ios: {
        steps: [
          "Toca Compartir, el cuadrado con una flecha hacia arriba.",
          "Baja y toca «Añadir a pantalla de inicio».",
          "Toca «Añadir». Haoly aparecerá con los demás iconos.",
        ],
        shareNote: "En las versiones recientes de Safari, Compartir puede estar dentro del botón «…».",
        guestTitle: "Antes de instalar",
        guestBody:
          "La app instalada empieza vacía: no comparte tu progreso con este navegador. Si quieres conservarlo, entra primero con una cuenta.",
        signInFirst: "Entrar primero",
        continueAnyway: "Continuar sin entrar",
        signedInBody:
          "Tendrás que entrar una vez más en la app instalada. Tu progreso estará ahí.",
      },
      android: {
        steps: [
          "Toca el menú del navegador (⋮).",
          "Toca «Instalar» o «Añadir a pantalla de inicio».",
          "Confirma. Haoly aparecerá con los demás iconos.",
        ],
      },
    },
    reminders: {
      title: "¿Quieres un recordatorio para estudiar?",
      body: "Un aviso a las 19:00, tú eliges cada cuánto. Sin culpas.",
      daily: "Cada día",
      weekly: "Cada semana",
      never: "No avisarme",
      close: "Ahora no",
      dialogTitle: "Recordatorios de estudio",
      dialogBody: "Un aviso a las 19:00, hora de tu dispositivo. Puedes cambiarlo o apagarlo cuando quieras.",
      off: "Apagados",
      saving: "Guardando…",
      enabled: (frequency) =>
        `Listo. Te avisaremos ${frequency === "daily" ? "cada día" : "cada semana"} a las 19:00.`,
      disabled: "Recordatorios apagados. No recibirás más avisos.",
      denied:
        "Tu navegador ha bloqueado las notificaciones. Para recibir recordatorios, permítelas para Haoly en los ajustes del sitio y vuelve a intentarlo.",
      failed: "No hemos podido activar los recordatorios. Revisa tu conexión y vuelve a intentarlo.",
      retry: "Reintentar",
      permissionBlocked: "Las notificaciones están bloqueadas en tu navegador.",
    },
  },
  en: {
    install: {
      title: "Keep Haoly on your Home Screen",
      body: "Open it with one tap, like any app.",
      nativeButton: "Install Haoly",
      stepsButton: "Show me how",
      close: "Close install suggestion",
      dialogTitle: "Add Haoly to your Home Screen",
      done: "Got it",
      ios: {
        steps: [
          "Tap Share, the square with an arrow pointing up.",
          "Scroll down and tap “Add to Home Screen”.",
          "Tap “Add”. Haoly will appear with your other icons.",
        ],
        shareNote: "In recent versions of Safari, Share can sit behind the “…” button.",
        guestTitle: "Before you install",
        guestBody:
          "The installed app starts empty: it doesn’t share your progress with this browser. To keep it, sign in first.",
        signInFirst: "Sign in first",
        continueAnyway: "Continue without signing in",
        signedInBody: "You’ll need to sign in once more in the installed app. Your progress will be there.",
      },
      android: {
        steps: [
          "Tap the browser menu (⋮).",
          "Tap “Install” or “Add to Home screen”.",
          "Confirm. Haoly will appear with your other icons.",
        ],
      },
    },
    reminders: {
      title: "Want a reminder to study?",
      body: "One nudge at 19:00, as often as you choose. No guilt trips.",
      daily: "Every day",
      weekly: "Every week",
      never: "Don’t remind me",
      close: "Not now",
      dialogTitle: "Study reminders",
      dialogBody: "One nudge at 19:00 on your device’s clock. Change it or turn it off whenever you like.",
      off: "Off",
      saving: "Saving…",
      enabled: (frequency) => `Done. We’ll remind you ${frequency === "daily" ? "every day" : "every week"} at 19:00.`,
      disabled: "Reminders are off. You won’t get any more nudges.",
      denied:
        "Your browser has blocked notifications. To get reminders, allow notifications for Haoly in the site settings, then try again.",
      failed: "We couldn’t turn on reminders. Check your connection and try again.",
      retry: "Try again",
      permissionBlocked: "Notifications are blocked in your browser.",
    },
  },
};
