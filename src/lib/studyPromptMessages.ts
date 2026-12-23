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
      steps: [string, string, string, string];
      shareNote: string;
      guestTitle: string;
      guestWarning: (cards: number) => string;
      signInFirst: string;
      continueAnyway: string;
      guestNote: string;
      guestSignIn: string;
      signedInBody: string;
    };
    android: { steps: [string, string, string] };
  };
  account: {
    title: string;
    body: string;
    signIn: string;
    close: string;
  };
  reminders: {
    title: string;
    /** `time` is the chosen hour, formatted like "19:00". */
    body: (time: string) => string;
    /** Opens the reminder settings from the study-screen question. */
    changeTime: string;
    daily: string;
    weekly: string;
    never: string;
    close: string;
    dialogTitle: string;
    dialogBody: string;
    off: string;
    timeLabel: string;
    saveTime: string;
    saving: string;
    enabled: (frequency: "daily" | "weekly", time: string) => string;
    /** Follows `enabled` once a test notification went out; `date` is the first reminder's day. */
    testSent: (date: string) => string;
    /** The push service would not take the test notification, so reminders were left off. */
    refused: string;
    disabled: string;
    denied: string;
    failed: string;
    timeFailed: string;
    retry: string;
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
          "Toca el botón de líneas, a la izquierda de la dirección.",
          "Toca «Compartir».",
          "Toca «Añadir a pantalla de inicio». Si no aparece, despliega más opciones o baja.",
          "Toca «Añadir». Haoly aparecerá con los demás iconos.",
        ],
        shareNote: "En iOS 26, el primer botón es «…». Si ya ves Compartir (el cuadrado con una flecha hacia arriba), empieza por el paso 2.",
        guestTitle: "Antes de instalar",
        guestWarning: (cards) =>
          `Has estudiado ${cards} cartas aquí, pero la app instalada empieza de cero. Para llevártelas, inicia sesión aquí y después una vez más en la app.`,
        signInFirst: "Iniciar sesión primero",
        continueAnyway: "Continuar sin iniciar sesión",
        guestNote:
          "La app instalada empieza de cero. Para llevarte tu progreso, inicia sesión aquí y también en la app.",
        guestSignIn: "Iniciar sesión aquí",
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
    account: {
      title: "Inicia sesión para guardar tu progreso",
      body: "¿Ya estudiabas en el navegador? Inicia sesión allí también para traerlo.",
      signIn: "Iniciar sesión",
      close: "Ahora no",
    },
    reminders: {
      title: "¿Quieres un recordatorio para estudiar?",
      body: (time) => `Un aviso a las ${time}, tú eliges cada cuánto. Sin culpas.`,
      changeTime: "Cambiar la hora",
      daily: "Cada día",
      weekly: "Cada semana",
      never: "No avisarme",
      close: "Ahora no",
      dialogTitle: "Recordatorios de estudio",
      dialogBody: "Elige cada cuánto y a qué hora, según el reloj de tu dispositivo. Puedes cambiarlo o apagarlo cuando quieras.",
      off: "Apagados",
      timeLabel: "Hora",
      saveTime: "Guardar hora",
      saving: "Guardando…",
      enabled: (frequency, time) =>
        `Listo. Te avisaremos ${frequency === "daily" ? "cada día" : "cada semana"} a las ${time}.`,
      testSent: (date) =>
        `El primero llega el ${date}. Te acabamos de enviar una notificación de prueba: si no la ves, revisa las notificaciones de Haoly en los ajustes del dispositivo.`,
      refused:
        "El servicio de notificaciones de tu dispositivo ha rechazado la prueba, así que los recordatorios están apagados. Vuelve a intentarlo en unos minutos.",
      disabled: "Recordatorios apagados. No recibirás más avisos.",
      denied:
        "Tu navegador ha bloqueado las notificaciones. Para recibir recordatorios, permítelas para Haoly en los ajustes del sitio y vuelve a intentarlo.",
      failed: "No hemos podido activar los recordatorios. Revisa tu conexión y vuelve a intentarlo.",
      timeFailed: "No hemos podido cambiar la hora. Revisa tu conexión y vuelve a intentarlo.",
      retry: "Reintentar",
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
          "Tap the lines button, to the left of the address.",
          "Tap “Share”.",
          "Tap “Add to Home Screen”. If it isn’t there, tap “View More” or scroll down.",
          "Tap “Add”. Haoly will appear with your other icons.",
        ],
        shareNote: "On iOS 26, the first button is “…”. If you can already see Share (the square with an arrow pointing up), start at step 2.",
        guestTitle: "Before you install",
        guestWarning: (cards) =>
          `You’ve studied ${cards} cards here, but the installed app starts fresh. To bring them along, sign in here, then once more in the app.`,
        signInFirst: "Sign in first",
        continueAnyway: "Continue without signing in",
        guestNote: "The installed app starts fresh. To bring your progress along, sign in here and in the app.",
        guestSignIn: "Sign in here",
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
    account: {
      title: "Sign in to save your progress",
      body: "Already studied in your browser? Sign in there too to bring it here.",
      signIn: "Sign in",
      close: "Not now",
    },
    reminders: {
      title: "Want a reminder to study?",
      body: (time) => `One nudge at ${time}, as often as you choose. No guilt trips.`,
      changeTime: "Change the time",
      daily: "Every day",
      weekly: "Every week",
      never: "Don’t remind me",
      close: "Not now",
      dialogTitle: "Study reminders",
      dialogBody: "Choose how often and at what time, on your device’s clock. Change it or turn it off whenever you like.",
      off: "Off",
      timeLabel: "Time",
      saveTime: "Save time",
      saving: "Saving…",
      enabled: (frequency, time) => `Done. We’ll remind you ${frequency === "daily" ? "every day" : "every week"} at ${time}.`,
      testSent: (date) =>
        `The first one arrives on ${date}. We just sent you a test notification: if you don’t see it, check Haoly’s notifications in your device settings.`,
      refused:
        "Your device’s notification service refused the test, so reminders are off. Try again in a few minutes.",
      disabled: "Reminders are off. You won’t get any more nudges.",
      denied:
        "Your browser has blocked notifications. To get reminders, allow notifications for Haoly in the site settings, then try again.",
      failed: "We couldn’t turn on reminders. Check your connection and try again.",
      timeFailed: "We couldn’t change the time. Check your connection and try again.",
      retry: "Try again",
    },
  },
};
