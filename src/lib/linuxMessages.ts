import type { Locale } from "../types";

// The Linux app's section on the landing page.

/** The published release (.github/workflows/linux-release.yml). GitHub's "latest" one is the Mac app's. */
export const LINUX_VERSION = "0.1.5";
export const LINUX_DOWNLOAD_URL = `https://github.com/janbsc4/haoly/releases/download/linux-v${LINUX_VERSION}/Haoly-x86_64.AppImage`;
export const LINUX_SOURCE_URL = "https://github.com/janbsc4/haoly/tree/main/linux";

export const linuxMessages = {
  es: {
    download: "Descargar para Linux",
    requirement: "Unos 120 MB. Para PC de 64 bits (x86-64) con Ubuntu 22.04, Fedora 36 o posterior.",
    beta: {
      badge: "Beta",
      note: "Una app nativa con el aspecto de tu escritorio y su propia voz china, que funciona sin conexión. Es una beta: si algo falla, la versión web tiene las mismas cartas y, con tu cuenta, el mismo progreso.",
    },
    landing: {
      teaser: "¿Usas Linux? También hay app.",
      screenshot: "La app de Haoly para Linux, con una carta de estudio y la barra lateral",
      more: "Ver el código de la app para Linux",
    },
    first: {
      heading: "Abrirla por primera vez",
      intro: "Es un solo archivo y no hay que instalar nada:",
      steps: [
        "Descarga Haoly-x86_64.AppImage.",
        "En sus propiedades, permite que se ejecute como programa.",
        "Ábrelo con doble clic.",
      ],
      note: "Las cartas y las versiones nuevas de la app llegan solas. Si tienes la 0.1.2 o una anterior, descárgala una última vez aquí.",
    },
  },
  en: {
    download: "Download for Linux",
    requirement: "About 120 MB. For 64-bit PCs (x86-64) on Ubuntu 22.04, Fedora 36 or later.",
    beta: {
      badge: "Beta",
      note: "A native app that looks like the rest of your desktop and brings its own Chinese voice, which works offline. It's a beta: if something breaks, the web version has the same cards and, with your account, the same progress.",
    },
    landing: {
      teaser: "On Linux? There's an app for you too.",
      screenshot: "Haoly's Linux app, with a study card and the sidebar",
      more: "See the Linux app's code",
    },
    first: {
      heading: "Opening it the first time",
      intro: "It's a single file, with nothing to install:",
      steps: [
        "Download Haoly-x86_64.AppImage.",
        "In its properties, allow it to run as a program.",
        "Double-click it.",
      ],
      note: "New cards and new versions of the app arrive on their own. If you have 0.1.2 or older, download it here one last time.",
    },
  },
} satisfies Record<Locale, unknown>;
