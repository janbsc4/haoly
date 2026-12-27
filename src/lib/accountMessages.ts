import type { Locale } from "../types";
import type { AuthErrorKey } from "./accountAuth";

// Copy for the sign-in and account dialogs. Both load lazily, so this lives
// apart from messages.ts, which every visitor downloads.

type EmailMode = "signIn" | "create" | "reset";

interface ModeCopy {
  title: string;
  submit: string;
  pending: string;
}

export interface AccountMessages {
  signIn: {
    googleReady: string;
    googlePreparing: string;
    configNote: string;
    notNow: string;
    or: string;
    email: string;
    password: string;
    newPassword: string;
    passwordHint: string;
    modes: Record<EmailMode, ModeCopy>;
    forgotPassword: string;
    createAccount: string;
    haveAccount: string;
    backToSignIn: string;
    resetIntro: string;
    resetSent: string;
    /** What happens to what was studied on this device before signing in. */
    guest: {
      joins: string;
      nothingHere: string;
      question: string;
      join: string;
      joinDetail: string;
      discard: string;
      discardDetail: string;
    };
    privacy: { before: string; link: string; after: string };
    created: { title: string; body: string; verifyBody: string; done: string };
  };
  verification: {
    resend: string;
    sent: string;
  };
  errors: Record<AuthErrorKey, string>;
  settings: {
    title: string;
    closeLabel: string;
    emailHeading: string;
    verified: string;
    unverified: string;
    password: {
      heading: string;
      current: string;
      next: string;
      submit: string;
      done: string;
    };
    addPassword: { heading: string; body: string; submit: string; done: string };
    google: { heading: string; connected: string; body: string; connect: string; done: string };
    reauth: {
      title: string;
      passwordBody: string;
      googleBody: string;
      password: string;
      confirm: string;
      google: string;
      cancel: string;
    };
    delete: {
      heading: string;
      body: string;
      button: string;
      confirmTitle: string;
      confirmBody: string;
      confirm: string;
      working: string;
      keep: string;
      failed: string;
      incomplete: string;
    };
    privacy: string;
  };
}

const en: AccountMessages = {
  signIn: {
    googleReady: "Continue with Google",
    googlePreparing: "Preparing Google…",
    configNote: "Sync isn't configured yet. You can keep studying on this device.",
    notNow: "Not now",
    or: "or use your email",
    email: "Email",
    password: "Password",
    newPassword: "Create a password",
    passwordHint: "At least 6 characters.",
    modes: {
      signIn: { title: "Sign in with email", submit: "Sign in", pending: "Signing in…" },
      create: { title: "Create an account", submit: "Create account", pending: "Creating account…" },
      reset: { title: "Reset your password", submit: "Send reset link", pending: "Sending…" },
    },
    forgotPassword: "Forgot your password?",
    createAccount: "Create an account",
    haveAccount: "I already have an account",
    backToSignIn: "Back to sign in",
    resetIntro: "Enter your email and we'll send you a link to choose a new password.",
    resetSent: "If there's an account for that address, we've sent a link to reset the password.",
    guest: {
      joins: "Your progress, favorites and packs on this device will be saved to your account.",
      nothingHere: "The progress, favorites and packs in your account will appear on this device.",
      question: "If your account already has progress:",
      join: "Combine both",
      joinDetail: "For a card you studied in both, the latest answer counts.",
      discard: "Keep only the account's",
      discardDetail: "The progress, favorites and packs on this device are deleted.",
    },
    privacy: {
      before: "By creating an account you agree to how we handle your data, explained in our ",
      link: "privacy policy",
      after: ".",
    },
    created: {
      title: "Your account is ready",
      body: "Your progress on this device is now saved to your account.",
      verifyBody: "We sent a link to {email}. Open it to verify your address; Léi needs a verified email.",
      done: "Continue studying",
    },
  },
  verification: {
    resend: "Resend verification email",
    sent: "Verification email sent.",
  },
  errors: {
    wrongCredentials: "The email or password isn't right. Check them and try again.",
    weakPassword: "Choose a longer password, at least 6 characters.",
    invalidEmail: "That doesn't look like an email address.",
    tooManyAttempts: "Too many attempts. Wait a few minutes and try again.",
    offline: "No connection. Check your internet and try again.",
    couldNotCreate:
      "We couldn't create the account with those details. If you already use Haoly, sign in or reset your password.",
    credentialInUse: "That sign-in method already belongs to another Haoly account, so it can't be connected here.",
    generic: "Something went wrong. Try again in a moment.",
  },
  settings: {
    title: "Account settings",
    closeLabel: "Close",
    emailHeading: "Email",
    verified: "Verified",
    unverified: "Not verified yet. Check your inbox, or ask for a new link.",
    password: {
      heading: "Change password",
      current: "Current password",
      next: "New password",
      submit: "Change password",
      done: "Password changed.",
    },
    addPassword: {
      heading: "Add a password",
      body: "You sign in with Google. Add a password to also sign in with your email.",
      submit: "Add password",
      done: "Password added. You can now sign in with your email too.",
    },
    google: {
      heading: "Google",
      connected: "Google is connected to this account.",
      body: "Connect Google so one account keeps all your progress, however you sign in.",
      connect: "Connect Google",
      done: "Google connected.",
    },
    reauth: {
      title: "Confirm it's you",
      passwordBody: "For your security, enter your password to continue.",
      googleBody: "For your security, sign in with Google again to continue.",
      password: "Password",
      confirm: "Confirm",
      google: "Sign in with Google",
      cancel: "Cancel",
    },
    delete: {
      heading: "Delete account",
      body: "Permanently remove your account and everything you saved: progress, favorites and open packs.",
      button: "Delete account…",
      confirmTitle: "Delete your account?",
      confirmBody:
        "This can't be undone. We'll delete your progress, favorites and open packs from our servers and remove your sign-in. Nothing on this device will be left from your account.",
      confirm: "Yes, delete my account",
      working: "Deleting…",
      keep: "Keep my account",
      failed: "Couldn't delete the account. Check your connection and try again.",
      incomplete:
        "We deleted your study data, but couldn't remove your sign-in. Try again to finish.",
    },
    privacy: "Privacy policy",
  },
};

const es: AccountMessages = {
  signIn: {
    googleReady: "Continuar con Google",
    googlePreparing: "Preparando Google…",
    configNote:
      "La sincronización todavía no está configurada. Puedes seguir estudiando en este dispositivo.",
    notNow: "Ahora no",
    or: "o usa tu correo",
    email: "Correo electrónico",
    password: "Contraseña",
    newPassword: "Crea una contraseña",
    passwordHint: "Al menos 6 caracteres.",
    modes: {
      signIn: { title: "Entrar con tu correo", submit: "Iniciar sesión", pending: "Entrando…" },
      create: { title: "Crear una cuenta", submit: "Crear cuenta", pending: "Creando cuenta…" },
      reset: { title: "Restablecer tu contraseña", submit: "Enviar enlace", pending: "Enviando…" },
    },
    forgotPassword: "¿Olvidaste tu contraseña?",
    createAccount: "Crear una cuenta",
    haveAccount: "Ya tengo una cuenta",
    backToSignIn: "Volver a iniciar sesión",
    resetIntro: "Escribe tu correo y te enviaremos un enlace para elegir una contraseña nueva.",
    resetSent: "Si hay una cuenta con ese correo, te hemos enviado un enlace para restablecer la contraseña.",
    guest: {
      joins: "Tu progreso, favoritas y packs de este dispositivo se guardarán en tu cuenta.",
      nothingHere: "El progreso, las favoritas y los packs de tu cuenta aparecerán en este dispositivo.",
      question: "Si tu cuenta ya tiene progreso:",
      join: "Combinar los dos",
      joinDetail: "Si estudiaste una carta en ambos, cuenta la última respuesta.",
      discard: "Quedarme solo con el de la cuenta",
      discardDetail: "El progreso, las favoritas y los packs de este dispositivo se borran.",
    },
    privacy: {
      before: "Al crear una cuenta aceptas cómo tratamos tus datos, que explicamos en nuestra ",
      link: "política de privacidad",
      after: ".",
    },
    created: {
      title: "Tu cuenta está lista",
      body: "Tu progreso de este dispositivo ya se guarda en tu cuenta.",
      verifyBody:
        "Hemos enviado un enlace a {email}. Ábrelo para verificar tu correo; Léi necesita un correo verificado.",
      done: "Seguir estudiando",
    },
  },
  verification: {
    resend: "Reenviar correo de verificación",
    sent: "Correo de verificación enviado.",
  },
  errors: {
    wrongCredentials: "El correo o la contraseña no son correctos. Revísalos e inténtalo de nuevo.",
    weakPassword: "Elige una contraseña más larga, de al menos 6 caracteres.",
    invalidEmail: "Eso no parece un correo electrónico.",
    tooManyAttempts: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo.",
    offline: "No hay conexión. Revisa tu internet e inténtalo de nuevo.",
    couldNotCreate:
      "No hemos podido crear la cuenta con esos datos. Si ya usas Haoly, inicia sesión o restablece tu contraseña.",
    credentialInUse:
      "Ese método de acceso ya pertenece a otra cuenta de Haoly, así que no se puede conectar aquí.",
    generic: "Algo salió mal. Inténtalo de nuevo en un momento.",
  },
  settings: {
    title: "Ajustes de la cuenta",
    closeLabel: "Cerrar",
    emailHeading: "Correo",
    verified: "Verificado",
    unverified: "Aún sin verificar. Mira tu bandeja de entrada o pide un enlace nuevo.",
    password: {
      heading: "Cambiar contraseña",
      current: "Contraseña actual",
      next: "Contraseña nueva",
      submit: "Cambiar contraseña",
      done: "Contraseña cambiada.",
    },
    addPassword: {
      heading: "Añadir una contraseña",
      body: "Entras con Google. Añade una contraseña para entrar también con tu correo.",
      submit: "Añadir contraseña",
      done: "Contraseña añadida. Ya puedes entrar también con tu correo.",
    },
    google: {
      heading: "Google",
      connected: "Google está conectado a esta cuenta.",
      body: "Conecta Google para que una sola cuenta guarde todo tu progreso, entres como entres.",
      connect: "Conectar Google",
      done: "Google conectado.",
    },
    reauth: {
      title: "Confirma que eres tú",
      passwordBody: "Por tu seguridad, escribe tu contraseña para continuar.",
      googleBody: "Por tu seguridad, vuelve a iniciar sesión con Google para continuar.",
      password: "Contraseña",
      confirm: "Confirmar",
      google: "Iniciar sesión con Google",
      cancel: "Cancelar",
    },
    delete: {
      heading: "Eliminar cuenta",
      body: "Elimina para siempre tu cuenta y todo lo que guardaste: progreso, favoritas y packs abiertos.",
      button: "Eliminar cuenta…",
      confirmTitle: "¿Eliminar tu cuenta?",
      confirmBody:
        "No se puede deshacer. Borraremos de nuestros servidores tu progreso, favoritas y packs abiertos, y quitaremos tu inicio de sesión. En este dispositivo no quedará nada de tu cuenta.",
      confirm: "Sí, eliminar mi cuenta",
      working: "Eliminando…",
      keep: "Conservar mi cuenta",
      failed: "No se pudo eliminar la cuenta. Comprueba tu conexión e inténtalo de nuevo.",
      incomplete:
        "Hemos borrado tus datos de estudio, pero no se pudo eliminar tu inicio de sesión. Inténtalo de nuevo para terminar.",
    },
    privacy: "Política de privacidad",
  },
};

export const accountMessages: Record<Locale, AccountMessages> = { es, en };
