import type { Locale } from "../types";

// The Mac app's download page, and its section on the landing page. Without an Apple developer membership, macOS stops the
// app the first time, so the page has to say what to do about it. The steps follow
// https://support.apple.com/guide/mac-help/open-a-mac-app-from-an-unidentified-developer-mh40616/mac

/** The newest release, whichever it is (.github/workflows/mac-release.yml). */
export const MAC_DOWNLOAD_URL = "https://github.com/janbsc4/haoly/releases/latest/download/Haoly.dmg";
export const SOURCE_URL = "https://github.com/janbsc4/haoly/tree/main/mac";

interface MacMessages {
  title: string;
  description: string;
  back: string;
  intro: string;
  download: string;
  requirement: string;
  beta: { badge: string; note: string };
  landing: { teaser: string; screenshot: string; more: string };
  first: { heading: string; intro: string; steps: string[]; note: string; after: string };
  features: { heading: string; items: string[] };
  source: { before: string; link: string; after: string };
  otherwise: { before: string; link: string; after: string };
}

export const macMessages: Record<Locale, MacMessages> = {
  es: {
    title: "Haoly para Mac",
    description: "Descarga la app nativa de Haoly para macOS y aprende cómo abrirla por primera vez.",
    back: "Volver a Haoly",
    intro: "Las mismas tarjetas, en una app nativa: se abre al instante y funciona sin conexión.",
    download: "Descargar para Mac",
    requirement: "Necesita macOS 26 o posterior.",
    beta: {
      badge: "Beta",
      note: "Es una beta: ya se puede estudiar con ella, pero aún le falta un poco de horno. Si algo falla, la versión web tiene las mismas cartas y, con tu cuenta, el mismo progreso.",
    },
    landing: {
      teaser: "¿Tienes un Mac? También hay app.",
      screenshot: "La app de Haoly para Mac, con una carta de estudio y la barra lateral",
      more: "Más sobre la app para Mac",
    },
    first: {
      heading: "Abrirla por primera vez",
      intro:
        "Haoly aún no está registrada en Apple, así que macOS la detiene la primera vez. Solo hay que hacer esto una vez:",
      steps: [
        "Abre Haoly.dmg y arrastra Haoly a la carpeta Aplicaciones.",
        "Abre Haoly. macOS dirá que no puede comprobarla: cierra el aviso sin pulsar «Trasladar a la papelera».",
        "Abre Ajustes del Sistema → Privacidad y seguridad y baja hasta «Seguridad».",
        "Junto al aviso sobre Haoly, pulsa «Abrir igualmente», confírmalo y escribe la contraseña de tu Mac.",
      ],
      note: "El botón «Abrir igualmente» solo aparece durante una hora después de intentar abrirla. Si no lo ves, vuelve a abrir Haoly.",
      after: "A partir de ahí se abre como cualquier app y se actualiza sola.",
    },
    features: {
      heading: "Qué incluye",
      items: [
        "Estudio, Dominadas, Favoritas y todos los packs.",
        "Los ejercicios de escucha y las conversaciones con Léi.",
        "Tu cuenta: el progreso se sincroniza con la web y el móvil.",
        "Todo con el teclado (espacio, 1, 2 y 3) o deslizando dos dedos en el trackpad.",
      ],
    },
    source: { before: "El código es público: puedes ", link: "leerlo o compilar la app tú mismo", after: "." },
    otherwise: { before: "¿Prefieres no instalar nada? ", link: "Estudia en el navegador", after: "." },
  },
  en: {
    title: "Haoly for Mac",
    description: "Download Haoly's native app for macOS and see how to open it the first time.",
    back: "Back to Haoly",
    intro: "The same cards in a native app: it opens at once and works offline.",
    download: "Download for Mac",
    requirement: "Needs macOS 26 or later.",
    beta: {
      badge: "Beta",
      note: "It's a beta: you can already study with it, but it needs a bit more time in the oven. If something breaks, the web version has the same cards and, with your account, the same progress.",
    },
    landing: {
      teaser: "On a Mac? There's an app for that too.",
      screenshot: "Haoly's Mac app, with a study card and the sidebar",
      more: "More about the Mac app",
    },
    first: {
      heading: "Opening it the first time",
      intro: "Haoly isn't registered with Apple yet, so macOS stops it the first time. You only do this once:",
      steps: [
        "Open Haoly.dmg and drag Haoly to the Applications folder.",
        "Open Haoly. macOS will say it can't verify it: click “Done”, not “Move to Trash”.",
        "Open System Settings → Privacy & Security and scroll down to “Security”.",
        "Next to the message about Haoly, click “Open Anyway”, confirm, and enter your Mac's password.",
      ],
      note: "The “Open Anyway” button is only there for about an hour after you try to open the app. If you don't see it, open Haoly again.",
      after: "From then on it opens like any other app and keeps itself up to date.",
    },
    features: {
      heading: "What's in it",
      items: [
        "Study, Mastered, Favorites and every pack.",
        "The listening drills and conversations with Léi.",
        "Your account: progress syncs with the web and your phone.",
        "Everything from the keyboard (Space, 1, 2 and 3) or by swiping on the trackpad.",
      ],
    },
    source: { before: "The code is public: you can ", link: "read it or build the app yourself", after: "." },
    otherwise: { before: "Rather not install anything? ", link: "Study in your browser", after: "." },
  },
};
