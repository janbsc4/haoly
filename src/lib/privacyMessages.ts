import type { Locale } from "../types";

// The privacy policy, one typed shape per locale. Every statement is backed by
// code: local storage (src/lib/local*.ts), Firebase (firebaseClient.ts),
// Léi (shared/chat.ts, worker/), reminders (shared/reminders.ts).

export const ISSUES_URL = "https://github.com/janbsc4/haoly/issues";

export interface PrivacySection {
  heading: string;
  paragraphs?: string[];
  items?: string[];
}

export interface PrivacyMessages {
  title: string;
  description: string;
  back: string;
  intro: string;
  sections: PrivacySection[];
  contact: { before: string; link: string; after: string };
}

const en: PrivacyMessages = {
  title: "Privacy policy",
  description: "What Haoly stores, what it sends to third parties, and how to delete your account.",
  back: "Back to Haoly",
  intro:
    "Haoly works without an account and collects as little as it can. This page explains what is stored, where it goes, and how to delete it.",
  sections: [
    {
      heading: "Without an account",
      paragraphs: [
        "As a guest, your progress, favorites, open packs, settings and Léi conversations are saved in this browser's local storage. They stay on this device unless you chat with Léi or turn on reminders, both explained below, and disappear if you clear the site's data.",
      ],
    },
    {
      heading: "With an account",
      paragraphs: ["Signing in lets your progress follow you to other devices. We use Google's Firebase for this:"],
      items: [
        "Firebase Authentication keeps your email address and, if you sign in with Google, your name. Passwords are handled by Firebase; we never see them. Firebase also sends the verification and password reset emails, and logs IP addresses for a limited time to prevent abuse.",
        "Firestore keeps your study state: which cards you are learning or have mastered, how many you answered, remembered and knew each day, your favorites, your open packs and when you last reset your study. It does not store card content or conversations.",
      ],
    },
    {
      heading: "Léi, the AI conversation partner",
      paragraphs: [
        "When you send a message, the recent conversation (at most the last 24 messages) and a selection of your study cards, with whether you are learning or have mastered them, are sent through a Cloudflare Worker to an AI provider via OpenRouter, which writes Léi's reply. Haoly does not store these messages: your conversation history stays in your browser. The AI providers process what they receive under their own policies.",
        "To keep usage fair, the Worker keeps counters of how many messages were sent today and this month. For signed-in learners the counter belongs to the account. For guests it belongs to a random identifier from your browser and a keyed hash of your IP address, never the address itself.",
      ],
    },
    {
      heading: "Study reminders",
      paragraphs: [
        "Reminders are optional and off by default. If you turn them on, we store what is needed to send them: your browser's push address and keys, how often and at what time you want them, your time zone, your language and when the next one is due. If you are signed in, we also store an opaque keyed hash of your account so deleting the account can find your devices. All of it is deleted when you turn reminders off. If your browser's push service refuses a notification, we log which service it was and the reason it gave, never your device's address.",
      ],
    },
    {
      heading: "The Mac app",
      paragraphs: [
        "What this page says about your browser applies to the app and your Mac: a guest's progress and all conversations stay in the app's own folder, and your sign-in is kept in a file only your Mac can read. Its reminders are scheduled on your Mac and never reach our servers. The app looks for new cards on haoly.app and for new versions on GitHub, which see your IP address when it does.",
      ],
    },
    {
      heading: "The Linux app",
      paragraphs: [
        "The same applies to the app and your PC: a guest's progress and all conversations stay in the app's own folder, and your sign-in is kept in your desktop's keyring or, without one, in a file only you can read. The app looks for new cards and new versions on haoly.app and downloads the versions from GitHub, which see your IP address when it does.",
      ],
    },
    {
      heading: "Deleting your account",
      paragraphs: ["Open the account menu, choose Account settings, then Delete account. Haoly will:"],
      items: [
        "ask you to sign in again if your last sign-in was a while ago;",
        "remove your reminder subscriptions;",
        "delete your progress, daily records, favorites and open packs from Firestore;",
        "delete your Firebase account, including your email;",
        "clear this account's data from this browser.",
      ],
    },
    {
      heading: "What remains after deletion",
      paragraphs: [
        "We keep two small records under your old account's random identifier, with no name, email or study data: the time of deletion, which stops devices that were still signed in from restoring your data, and, if you used Léi, the count of messages you sent. Copies saved in the browsers of other devices you used stay there until you sign out or clear the site's data.",
      ],
    },
    {
      heading: "Other services",
      paragraphs: [
        "The site is hosted on GitHub Pages. Firebase (Google) provides sign-in and storage. Cloudflare runs Léi and the reminders. OpenRouter and its model providers answer Léi's messages. Reminders travel through your browser's push service. Haoly does not use advertising or analytics trackers.",
      ],
    },
  ],
  contact: {
    before: "Questions or requests about your data? Open an issue on ",
    link: "GitHub",
    after: ". Issues are public, so don't post private details there.",
  },
};

const es: PrivacyMessages = {
  title: "Política de privacidad",
  description: "Qué guarda Haoly, qué envía a terceros y cómo eliminar tu cuenta.",
  back: "Volver a Haoly",
  intro:
    "Haoly funciona sin cuenta y recoge lo mínimo. Esta página explica qué se guarda, adónde va y cómo borrarlo.",
  sections: [
    {
      heading: "Sin cuenta",
      paragraphs: [
        "Como invitado, tu progreso, favoritas, packs abiertos, ajustes y conversaciones con Léi se guardan en el almacenamiento local de este navegador. Se quedan en este dispositivo salvo que hables con Léi o actives los recordatorios, como explicamos más abajo, y desaparecen si borras los datos del sitio.",
      ],
    },
    {
      heading: "Con una cuenta",
      paragraphs: ["Iniciar sesión permite que tu progreso te siga a otros dispositivos. Para ello usamos Firebase, de Google:"],
      items: [
        "Firebase Authentication guarda tu correo y, si entras con Google, tu nombre. Firebase gestiona las contraseñas; nosotros nunca las vemos. También envía los correos de verificación y de restablecimiento, y registra direcciones IP durante un tiempo limitado para evitar abusos.",
        "Firestore guarda tu estado de estudio: qué cartas estás aprendiendo o dominas, cuántas respondiste, recordaste y sabías cada día, tus favoritas, tus packs abiertos y cuándo restableciste tu estudio por última vez. No guarda el contenido de las cartas ni las conversaciones.",
      ],
    },
    {
      heading: "Léi, tu compañero de conversación con IA",
      paragraphs: [
        "Cuando envías un mensaje, la conversación reciente (como máximo los últimos 24 mensajes) y una selección de tus cartas de estudio, con su estado de aprendiendo o dominada, se envían a través de un Worker de Cloudflare a un proveedor de IA mediante OpenRouter, que escribe la respuesta de Léi. Haoly no guarda esos mensajes: tu historial se queda en tu navegador. Los proveedores de IA tratan lo que reciben según sus propias políticas.",
        "Para que el uso sea justo, el Worker lleva contadores de los mensajes enviados hoy y este mes. Si has iniciado sesión, el contador pertenece a tu cuenta. Si eres invitado, pertenece a un identificador aleatorio de tu navegador y a un hash con clave de tu IP, nunca a la dirección misma.",
      ],
    },
    {
      heading: "Recordatorios de estudio",
      paragraphs: [
        "Los recordatorios son opcionales y están desactivados por defecto. Si los activas, guardamos lo necesario para enviarlos: la dirección y las claves push de tu navegador, cada cuánto y a qué hora los quieres, tu zona horaria, tu idioma y cuándo toca el siguiente. Si has iniciado sesión, guardamos también un hash opaco con clave de tu cuenta para que al eliminarla podamos encontrar tus dispositivos. Todo se borra cuando los desactivas. Si el servicio push de tu navegador rechaza una notificación, registramos qué servicio fue y el motivo que dio, nunca la dirección de tu dispositivo.",
      ],
    },
    {
      heading: "La app para Mac",
      paragraphs: [
        "Lo que esta página dice de tu navegador vale para la app y tu Mac: el progreso de un invitado y todas las conversaciones se quedan en la carpeta de la app, y tu inicio de sesión se guarda en un archivo que solo tu Mac puede leer. Sus recordatorios se programan en tu Mac y nunca pasan por nuestros servidores. La app busca tarjetas nuevas en haoly.app y versiones nuevas en GitHub, que ven tu dirección IP al hacerlo.",
      ],
    },
    {
      heading: "La app para Linux",
      paragraphs: [
        "Lo mismo vale para la app y tu PC: el progreso de un invitado y todas las conversaciones se quedan en la carpeta de la app, y tu inicio de sesión se guarda en el llavero de tu escritorio o, si no hay, en un archivo que solo tú puedes leer. La app busca tarjetas y versiones nuevas en haoly.app y descarga las versiones de GitHub, que ven tu dirección IP al hacerlo.",
      ],
    },
    {
      heading: "Eliminar tu cuenta",
      paragraphs: ["Abre el menú de la cuenta, elige Ajustes de la cuenta y después Eliminar cuenta. Haoly:"],
      items: [
        "te pide iniciar sesión de nuevo si tu último inicio de sesión fue hace un rato;",
        "elimina tus suscripciones a recordatorios;",
        "borra de Firestore tu progreso, tus registros diarios, tus favoritas y tus packs abiertos;",
        "elimina tu cuenta de Firebase, incluido tu correo;",
        "borra los datos de esta cuenta de este navegador.",
      ],
    },
    {
      heading: "Qué queda después de eliminarla",
      paragraphs: [
        "Conservamos dos pequeños registros con el identificador aleatorio de tu antigua cuenta, sin nombre, correo ni datos de estudio: la hora de la eliminación, que impide que los dispositivos que seguían con la sesión iniciada restauren tus datos, y, si usaste a Léi, cuántos mensajes enviaste. Las copias guardadas en los navegadores de otros dispositivos que usaste se quedan allí hasta que cierres sesión o borres los datos del sitio.",
      ],
    },
    {
      heading: "Otros servicios",
      paragraphs: [
        "El sitio se aloja en GitHub Pages. Firebase (Google) ofrece el inicio de sesión y el almacenamiento. Cloudflare ejecuta a Léi y los recordatorios. OpenRouter y sus proveedores de modelos responden a los mensajes de Léi. Los recordatorios viajan por el servicio push de tu navegador. Haoly no usa publicidad ni rastreadores de analítica.",
      ],
    },
  ],
  contact: {
    before: "¿Dudas o peticiones sobre tus datos? Abre una incidencia en ",
    link: "GitHub",
    after: ". Las incidencias son públicas, así que no publiques datos privados.",
  },
};

export const privacyMessages: Record<Locale, PrivacyMessages> = { es, en };
