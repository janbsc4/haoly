import type {
  CardType,
  Locale,
  StudyView,
} from "../types";

function plural(
  value: number,
  singular: string,
  pluralForm = `${singular}s`,
): string {
  return `${value} ${value === 1 ? singular : pluralForm}`;
}

/**
 * Notice keys let the sync hook stay locale-agnostic: it reports which notice
 * happened and the interface renders the active locale's wording.
 */
export type NoticeKey =
  | "willSyncWhenOnline"
  | "syncStartFailed"
  | "syncPrepareFailed"
  | "syncPreparing"
  | "localResetDone"
  | "resetNeedsConnection"
  | "accountResetDone"
  | "accountResetFailed"
  | "signInFailed"
  | "signedOut"
  | "accountDeleted";

interface HelpStep {
  title: string;
  body: string;
}

/**
 * Every learner-facing string in the application. Both locales implement the
 * same `Messages` shape, so TypeScript rejects mismatched dictionary keys and
 * components never branch on locale for copy.
 */
export interface Messages {
  metadata: {
    description: string;
    socialDescription: string;
    ogLocale: string;
    ogImageAlt: string;
    noscript: string;
  };
  brand: {
    tagline: string;
    homeAria: string;
  };
  localeSwitcher: {
    aria: string;
    label: Record<Locale, string>;
    // Each language's own name, so it is recognizable whatever the current locale.
    name: Record<Locale, string>;
  };
  sync: {
    syncing: string;
    synced: string;
    offline: string;
    error: string;
    local: string;
    guest: string;
    retry: string;
  };
  account: {
    signIn: string;
    menuAria: string;
    yourAccount: string;
    stats: string;
    statsMastered: (count: number) => string;
    promptPinyin: string;
    resetStudy: string;
    signOut: string;
    settings: string;
    syncUnavailableTitle: string;
    initialsFallback: string;
  };
  views: Record<StudyView, string>;
  viewsAria: string;
  viewDescriptions: Record<StudyView, string>;
  cardTypes: Record<CardType, string>;
  topics: Record<string, string>;
  nav: {
    goToStudy: string;
  };
  guestNote: {
    body: string;
  };
  storageWarning: string;
  toastCloseAria: string;
  search: {
    trigger: string;
    triggerWithQuery: string;
    aria: string;
    placeholder: string;
    clearAria: string;
  };
  filters: {
    trigger: string;
    triggerWithCount: (count: number) => string;
    panelAria: string;
    collectionEyebrow: string;
    cardCount: (count: number) => string;
    topicLabel: string;
    allTopics: string;
    typeLabel: string;
    allTypes: string;
    clear: string;
    sheetTitle: string;
    sheetCloseAria: string;
    apply: string;
  };
  directions: {
    toMeaning: string;
    toHanzi: string;
    concept: string;
    legendToMeaning: string;
    legendToHanzi: string;
  };
  session: {
    loading: string;
    queueLoading: string;
    progressLabel: (index: number, total: number) => string;
    progressAria: string;
    panelAria: (viewLabel: string) => string;
    reveal: string;
    spaceKey: string;
    skip: string;
  };
  decisions: {
    continue: string;
    moveToStudy: string;
    moveToMastered: string;
    stillKnown: string;
    missed: string;
    recalled: string;
  };
  card: {
    promptEyebrow: string;
    reviewEyebrow: string;
    answerTitle: string;
    pinyin: string;
    explanation: string;
    example: string;
    favoriteAdd: string;
    favoriteRemove: string;
    speak: string;
  };
  voice: {
    trigger: string;
    title: string;
    closeAria: string;
    label: string;
    defaultOption: string;
    muteToggle: string;
    unmuteToggle: string;
    empty: string;
    instructionsToggle: string;
    instructionsTitle: string;
    instructions: { platform: string; body: string }[];
  };
  empty: {
    filteredTitle: string;
    studyTitle: string;
    studyBody: string;
    viewMastered: string;
    favoritesTitle: string;
    favoritesBody: string;
    masteredTitle: string;
  };
  summary: {
    eyebrow: string;
    title: (view: StudyView) => string;
    studyPrimary: (count: number) => string;
    studySecondary: (count: number) => string;
    reviewed: (count: number) => string;
    skipped: (count: number) => string;
    favoritesPracticed: (count: number) => string;
    masteredPrimary: (count: number) => string;
    masteredSecondary: (count: number) => string;
    studyRemaining: (count: number) => string;
    suggestionEyebrow: string;
    openPack: (title: string) => string;
    restart: (view: StudyView) => string;
  };
  help: {
    trigger: string;
    title: string;
    closeAria: string;
    steps: Record<StudyView | "packs" | "converse", HelpStep>;
    /** Web only: the Mac app explains its own gestures. */
    swiping: HelpStep;
    detailsFlow: string;
    properNames: { before: string; highlight: string; after: string };
    detailsAccount: string;
  };
  packs: {
    button: string;
    panelEyebrow: string;
    panelTitle: string;
    closeAria: string;
    intro: string;
    openedNotice: (title: string) => string;
    goToStudy: string;
    unopenedTitle: string;
    openedTitle: string;
    cardCount: (count: number) => string;
    openAria: (title: string, count: number, description: string) => string;
    openedAria: (title: string, count: number, description: string) => string;
    confirmEyebrowReady: string;
    confirmEyebrowOpening: string;
    confirmTitle: (title: string) => string;
    confirmBody: (count: number) => string;
    confirmBusy: (title: string) => string;
    confirmOpen: (title: string) => string;
    opening: string;
    cancel: string;
    resetEyebrow: string;
    resetDescription: (firstPackTitle: string, authenticated: boolean) => string;
    resetServerNote: string;
    resetConfirm: string;
    resetting: string;
  };
  login: {
    title: string;
    body: string;
  };
  notices: Record<NoticeKey, string>;
}

const es: Messages = {
  metadata: {
    description:
      "Aprende mandarín con cartas y practica tus palabras con Léi, tu compañero de conversación con IA. Con pinyin y explicaciones en español.",
    socialDescription:
      "De las cartas a la conversación: practica mandarín con tus palabras y la ayuda de Léi.",
    ogLocale: "es_ES",
    ogImageAlt: "Haoly: aprende chino, sin tonterías. Una carta con 你, nǐ, tú.",
    noscript: "Necesitas activar JavaScript para usar las cartas.",
  },
  brand: {
    tagline: "Aprende Mucho Chino",
    homeAria: "Haoly, inicio",
  },
  localeSwitcher: {
    aria: "Idioma",
    label: { es: "ES", en: "EN" },
    name: { es: "Español", en: "English" },
  },
  sync: {
    syncing: "Sincronizando…",
    synced: "Sincronizado",
    offline: "Sin conexión · cambios pendientes",
    error: "No se pudo sincronizar",
    local: "Guardado local",
    guest: "Invitado · guardado aquí",
    retry: "Reintentar",
  },
  account: {
    signIn: "Guardar progreso",
    menuAria: "Abrir menú de cuenta",
    yourAccount: "Tu cuenta",
    stats: "Tu progreso",
    statsMastered: (count) => (count === 1 ? "1 dominada" : `${count} dominadas`),
    promptPinyin: "Pinyin en la pregunta",
    resetStudy: "Restablecer estudio",
    signOut: "Cerrar sesión",
    settings: "Ajustes de la cuenta",
    syncUnavailableTitle: "La sincronización aún no está configurada",
    initialsFallback: "Tú",
  },
  views: {
    study: "Estudiar",
    mastered: "Dominadas",
    favorites: "Favoritas",
  },
  viewDescriptions: {
    study: "Piensa la respuesta, dila en voz alta y comprueba.",
    mastered: "Repasa lo que ya sabes para no olvidarlo.",
    favorites: "Las tarjetas que has guardado para volver a ellas.",
  },
  viewsAria: "Modos de estudio",
  cardTypes: {
    palabra: "Palabra",
    frase: "Frase",
    concepto: "Concepto",
  },
  topics: {
    acciones: "Acciones",
    clasificadores: "Clasificadores",
    comida: "Comida",
    fechas: "Fechas",
    lugares: "Lugares",
    movimiento: "Movimiento",
    numeros: "Números",
    personas: "Personas",
    rutina: "Rutina",
    basico: "Básico",
    bebidas: "Bebidas",
    caracteres: "Caracteres",
    cultura: "Cultura",
    descripcion: "Descripción",
    familia: "Familia",
    gramatica: "Gramática",
    nombres: "Nombres",
    paises: "Países",
    preguntas: "Preguntas",
    presentaciones: "Presentaciones",
    pronombres: "Pronombres",
    pronunciacion: "Pronunciación",
    puntuacion: "Puntuación",
    radicales: "Radicales",
    saludos: "Saludos",
    tiempo: "Tiempo",
    animales: "Animales",
    clima: "Clima",
    colores: "Colores",
    compras: "Compras",
    cortesia: "Cortesía",
    estudio: "Estudio",
    objetos: "Objetos",
    ocio: "Ocio",
    posicion: "Posición",
    salud: "Salud y cuerpo",
    trabajo: "Trabajo",
    transporte: "Transporte",
  },
  nav: {
    goToStudy: "Ir a Estudiar",
  },
  guestNote: {
    body:
      "Estás estudiando como invitado. Tu progreso, favoritas y packs se guardan en este dispositivo.",
  },
  storageWarning:
    "Tu progreso, favoritas y packs no se guardarán en este dispositivo.",
  toastCloseAria: "Cerrar aviso",
  search: {
    trigger: "Buscar",
    triggerWithQuery: "Buscar · 1",
    aria: "Buscar en las cartas",
    placeholder: "Buscar cartas…",
    clearAria: "Borrar búsqueda",
  },
  filters: {
    trigger: "Filtros",
    triggerWithCount: (count) => `Filtros · ${count}`,
    panelAria: "Filtros",
    collectionEyebrow: "Tu colección",
    cardCount: (count) => plural(count, "carta"),
    topicLabel: "Tema",
    allTopics: "Todos los temas",
    typeLabel: "Tipo",
    allTypes: "Todos los tipos",
    clear: "Limpiar filtros",
    sheetTitle: "Filtrar cartas",
    sheetCloseAria: "Cerrar filtros",
    apply: "Aplicar filtros",
  },
  directions: {
    toMeaning: "Chino → Español",
    toHanzi: "Español → Chino",
    concept: "Concepto · Español",
    legendToMeaning: "中 → ES",
    legendToHanzi: "ES → 中",
  },
  session: {
    loading: "Preparando tus cartas…",
    queueLoading: "Preparando esta cola…",
    progressLabel: (index, total) => `Carta ${index} de ${total}`,
    progressAria: "Progreso de la sesión",
    panelAria: (viewLabel) => `${viewLabel} cartas`,
    reveal: "Mostrar respuesta",
    spaceKey: "Espacio",
    skip: "Saltar",
  },
  decisions: {
    continue: "Continuar",
    moveToStudy: "Pasar a Estudiar",
    moveToMastered: "Pasar a Dominadas",
    stillKnown: "Aún la sé",
    missed: "No la sabía",
    recalled: "La sabía",
  },
  card: {
    promptEyebrow: "Tu pregunta",
    reviewEyebrow: "Repaso · ya dominada",
    answerTitle: "Respuesta",
    pinyin: "Pinyin",
    explanation: "Explicación",
    example: "Ejemplo",
    favoriteAdd: "Añadir carta a favoritas",
    favoriteRemove: "Quitar carta de favoritas",
    speak: "Escuchar pronunciación",
  },
  voice: {
    trigger: "Elegir voz de pronunciación",
    title: "Voz de pronunciación",
    closeAria: "Cerrar ajustes de voz",
    label: "Voz china",
    defaultOption: "Voz del sistema",
    muteToggle: "Silenciar pronunciación",
    unmuteToggle: "Activar pronunciación",
    empty: "Este dispositivo todavía no tiene voces chinas instaladas.",
    instructionsToggle: "¿Cómo consigo más voces?",
    instructionsTitle: "Conseguir voces chinas",
    instructions: [
      {
        platform: "macOS",
        body:
          "Ajustes del Sistema → Accesibilidad → Lectura y voz. Junto a Voz del sistema, pulsa el botón de información (ⓘ), busca Chino (China continental) y descarga una voz; las mejoradas o premium suenan más naturales. En versiones anteriores, busca Contenido hablado → Voz del sistema → Gestionar voces…. Cuando termine la descarga, vuelve a abrir el navegador y elige la voz en Voz de pronunciación → Voz china.",
      },
      {
        platform: "iPhone / iPad",
        body:
          "Ajustes → Accesibilidad → Lectura y voz → Voces → Chino. Elige la variante de China continental, abre una voz y toca el botón de descarga. En versiones anteriores, busca Contenido hablado en lugar de Lectura y voz. Cuando termine la descarga, vuelve a abrir Haoly y elige la voz en Voz de pronunciación → Voz china. Haoly solo muestra las voces que el navegador pone a su disposición; algunas voces descargadas pueden no aparecer.",
      },
      {
        platform: "Windows",
        body:
          "Configuración → Hora e idioma → Voz → Añadir voces → chino (simplificado, China).",
      },
      {
        platform: "Android",
        body:
          "Configuración → Sistema → Salida de texto a voz → motor de Google → instalar datos de voz para chino (simplificado).",
      },
    ],
  },
  empty: {
    filteredTitle: "No hay cartas que coincidan con estos filtros.",
    studyTitle: "No quedan cartas por estudiar en tus packs abiertos.",
    studyBody: "Abre otro pack o repasa tus cartas dominadas.",
    viewMastered: "Ver dominadas",
    favoritesTitle: "Aún no tienes cartas favoritas.",
    favoritesBody: "Usa la estrella de cualquier carta para añadirla a esta cola.",
    masteredTitle: "Aún no has marcado ninguna carta como dominada.",
  },
  summary: {
    eyebrow: "Buen trabajo",
    title: (view) =>
      view === "study"
        ? "Sesión completada"
        : view === "favorites"
          ? "Repaso de favoritas completado"
          : "Revisión completada",
    studyPrimary: (count) =>
      count === 1 ? "sigue en Estudiar" : "siguen en Estudiar",
    studySecondary: (count) =>
      count === 1 ? "pasó a Dominadas" : "pasaron a Dominadas",
    skipped: (count) => (count === 1 ? "saltada" : "saltadas"),
    reviewed: (count) => (count === 1 ? "repasada, sigue dominada" : "repasadas, siguen dominadas"),
    favoritesPracticed: (count) =>
      count === 1 ? "carta favorita practicada" : "cartas favoritas practicadas",
    masteredPrimary: (count) =>
      count === 1 ? "sigue dominada" : "siguen dominadas",
    masteredSecondary: (count) =>
      count === 1 ? "pasó a Estudiar" : "pasaron a Estudiar",
    studyRemaining: (count) =>
      plural(count, "carta disponible para seguir estudiando", "cartas disponibles para seguir estudiando"),
    suggestionEyebrow: "Siguiente sugerencia",
    openPack: (title) => `Abrir «${title}»`,
    restart: (view) =>
      view === "study"
        ? "Nueva sesión"
        : view === "favorites"
          ? "Repasar de nuevo"
          : "Revisar de nuevo",
  },
  help: {
    trigger: "¿Cómo funciona?",
    title: "Cómo funciona Haoly",
    closeAria: "Cerrar explicación",
    steps: {
      study: {
        title: "Estudiar",
        body:
          "Practica cartas nuevas de tus packs abiertos junto con las que estás aprendiendo. Revela la respuesta y di si la sabías: las que fallas vuelven unas cartas después y salen antes en las próximas sesiones. Pulsa Pasar a Dominadas si ya la dominas; de vez en cuando volverá para un repaso. También puedes saltarla por ahora. Con teclado: Espacio revela y marca La sabía, 1 marca No la sabía, 2 pasa la carta, 3 la salta y / abre la búsqueda.",
      },
      mastered: {
        title: "Dominadas",
        body:
          "Repasa lo que ya sabes. Continuar la mantiene en Dominadas; Pasar a Estudiar la devuelve a la práctica.",
      },
      favorites: {
        title: "Favoritas",
        body:
          "Marca una carta con la estrella para tenerla siempre a mano en una cola personal. Añadirla a Favoritas no la quita de Estudiar ni de Dominadas. Continuar no la mueve entre Estudiar y Dominadas; el otro botón sí, sin quitarla de Favoritas.",
      },
      packs: {
        title: "Packs",
        body:
          "Abre cualquier colección cuando quieras para añadir material nuevo a Estudiar. Los packs abiertos permanecen disponibles.",
      },
      converse: {
        title: "Conversa",
        body:
          "Elige un tema y Léi, tu compañero de conversación con IA, te pregunta en chino. Responde con tu propia frase usando las palabras que estás aprendiendo; si te equivocas, te explica por qué. Prueba tres mensajes sin cuenta y luego inicia sesión para seguir, con límites de uso. Necesita internet.",
      },
    },
    swiping: {
      title: "Desliza las cartas",
      body:
        "En el móvil, desliza la carta hacia un lado para ver la respuesta. Después, hacia la derecha si la sabías o hacia la izquierda si no. En un trackpad, hazlo con dos dedos.",
    },
    detailsFlow:
      "Las palabras y frases se practican por separado en chino → español y español → chino. Cada sentido tiene su propio progreso: pasar uno a Dominadas no cambia el otro. Los conceptos plantean una sola pregunta en español para recordar la regla. La búsqueda y los filtros solo cambian qué fichas ves en la cola actual.",
    properNames: {
      before: "Los nombres propios se muestran en ",
      highlight: "lila",
      after: " en caracteres chinos, pinyin y español.",
    },
    detailsAccount:
      "Como invitado, el progreso se guarda en este dispositivo. Si inicias sesión, tus estados, favoritas y packs también se sincronizan entre dispositivos.",
  },
  packs: {
    button: "Packs",
    panelEyebrow: "Elige tu próximo pack",
    panelTitle: "Packs de cartas",
    closeAria: "Cerrar packs",
    intro:
      "Elige cualquier pack para añadir sus cartas a Estudiar. Una vez abierto, permanecerá en tu colección.",
    openedNotice: (title) => `«${title}» ya está abierto.`,
    goToStudy: "Ir a Estudiar",
    unopenedTitle: "Por abrir",
    openedTitle: "Abiertos",
    cardCount: (count) => plural(count, "carta"),
    openAria: (title, count, description) =>
      `Abrir ${title}: ${plural(count, "carta")}. ${description}`,
    openedAria: (title, count, description) =>
      `${title}, abierto: ${plural(count, "carta")}. ${description}`,
    confirmEyebrowReady: "Listo para abrir",
    confirmEyebrowOpening: "Abriendo pack",
    confirmTitle: (title) => `Abrir ${title}`,
    confirmBody: (count) =>
      `Sus ${plural(count, "carta")} nuevas estarán disponibles en Estudiar. Este pack no se podrá cerrar por separado.`,
    confirmBusy: (title) => `Abriendo ${title}…`,
    confirmOpen: (title) => `Abrir «${title}»`,
    opening: "Abriendo…",
    cancel: "Cancelar",
    resetEyebrow: "Acción destructiva",
    resetDescription: (firstPackTitle, authenticated) =>
      `Se borrarán el progreso y las favoritas, y solo quedará abierto «${firstPackTitle}». Tus preferencias ${authenticated ? "y tu sesión" : "de interfaz"} se conservarán.`,
    resetServerNote:
      "Necesitamos confirmación del servidor antes de borrar los datos locales.",
    resetConfirm: "Borrar progreso y restablecer",
    resetting: "Restableciendo…",
  },
  login: {
    title: "Guarda tu progreso",
    body:
      "Inicia sesión para continuar en otros dispositivos.",
  },
  notices: {
    willSyncWhenOnline: "Guardaremos este cambio cuando vuelva la conexión.",
    syncStartFailed:
      "No se pudo iniciar la sincronización. Tu progreso local sigue a salvo.",
    syncPrepareFailed:
      "No se pudo preparar la sincronización. Tu progreso local sigue a salvo.",
    syncPreparing:
      "La sincronización se está preparando. Inténtalo de nuevo en un momento.",
    localResetDone: "Tu progreso se ha restablecido en este dispositivo.",
    resetNeedsConnection:
      "Necesitas conexión para restablecer una cuenta sincronizada.",
    accountResetDone: "Tu cuenta se ha restablecido.",
    accountResetFailed:
      "No se pudo confirmar el restablecimiento. No hemos borrado tus datos locales.",
    signInFailed: "No se pudo iniciar sesión. Tu progreso local sigue a salvo.",
    signedOut: "Sesión cerrada. Ahora estudias como invitado.",
    accountDeleted: "Hemos eliminado tu cuenta y tus datos de estudio. Ahora estudias como invitado.",
  },
};

const en: Messages = {
  metadata: {
    description:
      "Learn Mandarin with flashcards and practice your words with Léi, your AI conversation partner. With pinyin and explanations in English.",
    socialDescription:
      "From flashcards to conversation: practice Mandarin with your words and help from Léi.",
    ogLocale: "en_US",
    ogImageAlt: "Haoly: learn Chinese, skip the circus. A flashcard showing 你, nǐ, you.",
    noscript: "You need to enable JavaScript to use the flashcards.",
  },
  brand: {
    tagline: "Learn Lots of Chinese",
    homeAria: "Haoly, home",
  },
  localeSwitcher: {
    aria: "Language",
    label: { es: "ES", en: "EN" },
    name: { es: "Español", en: "English" },
  },
  sync: {
    syncing: "Syncing…",
    synced: "Synced",
    offline: "Offline · changes pending",
    error: "Couldn't sync",
    local: "Saved locally",
    guest: "Guest · saved on this device",
    retry: "Retry",
  },
  account: {
    signIn: "Save progress",
    menuAria: "Open account menu",
    yourAccount: "Your account",
    stats: "Your progress",
    statsMastered: (count) => `${count} mastered`,
    promptPinyin: "Pinyin on the prompt",
    resetStudy: "Reset study",
    signOut: "Sign out",
    settings: "Account settings",
    syncUnavailableTitle: "Sync isn't configured yet",
    initialsFallback: "You",
  },
  views: {
    study: "Study",
    mastered: "Mastered",
    favorites: "Favorites",
  },
  viewDescriptions: {
    study: "Think it through, say it aloud, then check your answer.",
    mastered: "Revisit what you know to keep it fresh.",
    favorites: "The cards you saved to come back to.",
  },
  viewsAria: "Study modes",
  cardTypes: {
    palabra: "Word",
    frase: "Phrase",
    concepto: "Concept",
  },
  topics: {
    acciones: "Actions",
    clasificadores: "Measure words",
    comida: "Food",
    fechas: "Dates",
    lugares: "Places",
    movimiento: "Movement",
    numeros: "Numbers",
    personas: "People",
    rutina: "Routine",
    basico: "Basics",
    bebidas: "Drinks",
    caracteres: "Characters",
    cultura: "Culture",
    descripcion: "Description",
    familia: "Family",
    gramatica: "Grammar",
    nombres: "Names",
    paises: "Countries",
    preguntas: "Questions",
    presentaciones: "Introductions",
    pronombres: "Pronouns",
    pronunciacion: "Pronunciation",
    puntuacion: "Punctuation",
    radicales: "Radicals",
    saludos: "Greetings",
    tiempo: "Time",
    animales: "Animals",
    clima: "Weather",
    colores: "Colors",
    compras: "Shopping",
    cortesia: "Politeness",
    estudio: "Studying",
    objetos: "Objects",
    ocio: "Leisure",
    posicion: "Position",
    salud: "Health and body",
    trabajo: "Work",
    transporte: "Transport",
  },
  nav: {
    goToStudy: "Go to Study",
  },
  guestNote: {
    body:
      "You're studying as a guest. Your progress, favorites, and packs are saved on this device.",
  },
  storageWarning:
    "Your progress, favorites, and packs won't be saved on this device.",
  toastCloseAria: "Close notice",
  search: {
    trigger: "Search",
    triggerWithQuery: "Search · 1",
    aria: "Search the cards",
    placeholder: "Search cards…",
    clearAria: "Clear search",
  },
  filters: {
    trigger: "Filters",
    triggerWithCount: (count) => `Filters · ${count}`,
    panelAria: "Filters",
    collectionEyebrow: "Your collection",
    cardCount: (count) => plural(count, "card"),
    topicLabel: "Topic",
    allTopics: "All topics",
    typeLabel: "Type",
    allTypes: "All types",
    clear: "Clear filters",
    sheetTitle: "Filter cards",
    sheetCloseAria: "Close filters",
    apply: "Apply filters",
  },
  directions: {
    toMeaning: "Chinese → English",
    toHanzi: "English → Chinese",
    concept: "Concept · English",
    legendToMeaning: "中 → EN",
    legendToHanzi: "EN → 中",
  },
  session: {
    loading: "Preparing your cards…",
    queueLoading: "Preparing this queue…",
    progressLabel: (index, total) => `Card ${index} of ${total}`,
    progressAria: "Session progress",
    panelAria: (viewLabel) => `${viewLabel} cards`,
    reveal: "Show answer",
    spaceKey: "Space",
    skip: "Skip",
  },
  decisions: {
    continue: "Continue",
    moveToStudy: "Move to Study",
    moveToMastered: "Move to Mastered",
    stillKnown: "Still know it",
    missed: "Missed it",
    recalled: "Got it",
  },
  card: {
    promptEyebrow: "Your question",
    reviewEyebrow: "Review · already mastered",
    answerTitle: "Answer",
    pinyin: "Pinyin",
    explanation: "Explanation",
    example: "Example",
    favoriteAdd: "Add card to favorites",
    favoriteRemove: "Remove card from favorites",
    speak: "Listen to pronunciation",
  },
  voice: {
    trigger: "Choose pronunciation voice",
    title: "Pronunciation voice",
    closeAria: "Close voice settings",
    label: "Chinese voice",
    defaultOption: "System voice",
    muteToggle: "Mute pronunciation",
    unmuteToggle: "Unmute pronunciation",
    empty: "This device has no Chinese voices installed yet.",
    instructionsToggle: "How do I get more voices?",
    instructionsTitle: "Getting Chinese voices",
    instructions: [
      {
        platform: "macOS",
        body:
          "System Settings → Accessibility → Read & Speak. Next to System voice, click the info button (ⓘ), find Chinese (China mainland), and download a voice; Enhanced or Premium voices sound more natural. On older versions, look for Spoken Content → System Voice → Manage Voices… instead. Once the download finishes, restart your browser and select the voice under Pronunciation voice → Chinese voice.",
      },
      {
        platform: "iPhone / iPad",
        body:
          "Settings → Accessibility → Read & Speak → Voices → Chinese. Choose the China mainland variety, open a voice, and tap the download button. On older versions, look for Spoken Content instead of Read & Speak. Once the download finishes, reopen Haoly and select the voice under Pronunciation voice → Chinese voice. Haoly only lists voices made available by your browser; some downloaded voices may not appear.",
      },
      {
        platform: "Windows",
        body:
          "Settings → Time & Language → Speech → Add voices → Chinese (Simplified, China).",
      },
      {
        platform: "Android",
        body:
          "Settings → System → Text-to-speech output → Google engine → install voice data for Chinese (Simplified).",
      },
    ],
  },
  empty: {
    filteredTitle: "No cards match these filters.",
    studyTitle: "No cards left to study in your open packs.",
    studyBody: "Open another pack or review your mastered cards.",
    viewMastered: "View mastered",
    favoritesTitle: "No favorite cards yet.",
    favoritesBody: "Use the star on any card to add it to this queue.",
    masteredTitle: "You haven't marked any card as mastered yet.",
  },
  summary: {
    eyebrow: "Nice work",
    title: (view) =>
      view === "study"
        ? "Study session complete"
        : view === "favorites"
          ? "Favorites review complete"
          : "Review complete",
    studyPrimary: () => "kept in Study",
    studySecondary: () => "moved to Mastered",
    skipped: () => "skipped",
    reviewed: () => "reviewed, still mastered",
    favoritesPracticed: (count) =>
      count === 1 ? "favorite card practiced" : "favorite cards practiced",
    masteredPrimary: () => "stayed mastered",
    masteredSecondary: () => "moved to Study",
    studyRemaining: (count) =>
      plural(count, "card available to keep studying", "cards available to keep studying"),
    suggestionEyebrow: "Next suggestion",
    openPack: (title) => `Open “${title}”`,
    restart: (view) =>
      view === "study"
        ? "New session"
        : view === "favorites"
          ? "Practice again"
          : "Review again",
  },
  help: {
    trigger: "How does it work?",
    title: "How Haoly works",
    closeAria: "Close explanation",
    steps: {
      study: {
        title: "Study",
        body:
          "Practice new cards from your open packs alongside cards you are learning. Reveal the answer and say whether you got it: cards you miss come back a few cards later and sooner in future sessions. Choose Move to Mastered once you know it well; it will come back now and then for a review. You can also skip it for now. On a keyboard: Space reveals and marks Got it, 1 marks Missed it, 2 moves the card, 3 skips it, and / opens search.",
      },
      mastered: {
        title: "Mastered",
        body:
          "Review what you already know. Continue keeps it in Mastered; Move to Study returns it to practice.",
      },
      favorites: {
        title: "Favorites",
        body:
          "Mark a card with the star to keep it at hand in a personal queue. Adding it to Favorites does not remove it from Study or Mastered. Continue does not move it between Study and Mastered; the other button does, without removing it from Favorites.",
      },
      packs: {
        title: "Packs",
        body:
          "Open any collection whenever you want to add new material to Study. Opened packs stay available.",
      },
      converse: {
        title: "Converse",
        body:
          "Pick a topic and Léi, your AI conversation partner, asks in Chinese. Answer with your own sentence using the words you are learning; if you get it wrong, Léi explains why. Try three messages without an account, then sign in to keep going, within usage limits. Internet required.",
      },
    },
    swiping: {
      title: "Swipe the cards",
      body:
        "On a phone, swipe the card sideways to see the answer. Then swipe right if you got it, or left if you missed it. On a trackpad, do it with two fingers.",
    },
    detailsFlow:
      "Words and phrases are practiced separately in Chinese → English and English → Chinese. Each direction has its own progress: moving one to Mastered does not change the other. Concepts ask a single question in English to recall the rule. Search and filters only change which cards you see in the current queue.",
    properNames: {
      before: "Proper names appear in ",
      highlight: "lilac",
      after: " in Chinese characters, pinyin, and English.",
    },
    detailsAccount:
      "As a guest, progress is saved on this device. If you sign in, your statuses, favorites, and packs also sync across devices.",
  },
  packs: {
    button: "Packs",
    panelEyebrow: "Choose your next pack",
    panelTitle: "Card packs",
    closeAria: "Close packs",
    intro:
      "Choose any pack to add its cards to Study. Once opened, it stays in your collection.",
    openedNotice: (title) => `“${title}” is now open.`,
    goToStudy: "Go to Study",
    unopenedTitle: "To open",
    openedTitle: "Open",
    cardCount: (count) => plural(count, "card"),
    openAria: (title, count, description) =>
      `Open ${title}: ${plural(count, "card")}. ${description}`,
    openedAria: (title, count, description) =>
      `${title}, open: ${plural(count, "card")}. ${description}`,
    confirmEyebrowReady: "Ready to open",
    confirmEyebrowOpening: "Opening pack",
    confirmTitle: (title) => `Open ${title}`,
    confirmBody: (count) =>
      `Its ${plural(count, "new card", "new cards")} will be available in Study. This pack can't be closed separately.`,
    confirmBusy: (title) => `Opening ${title}…`,
    confirmOpen: (title) => `Open “${title}”`,
    opening: "Opening…",
    cancel: "Cancel",
    resetEyebrow: "Destructive action",
    resetDescription: (firstPackTitle, authenticated) =>
      `Progress and favorites will be deleted, and only “${firstPackTitle}” will stay open. Your ${authenticated ? "preferences and your session" : "interface preferences"} will be kept.`,
    resetServerNote:
      "We need confirmation from the server before deleting local data.",
    resetConfirm: "Delete progress and reset",
    resetting: "Resetting…",
  },
  login: {
    title: "Save your progress",
    body:
      "Sign in to continue on other devices.",
  },
  notices: {
    willSyncWhenOnline: "We'll save this change when the connection is back.",
    syncStartFailed: "Couldn't start sync. Your local progress is still safe.",
    syncPrepareFailed: "Couldn't prepare sync. Your local progress is still safe.",
    syncPreparing: "Sync is still preparing. Try again in a moment.",
    localResetDone: "Your progress has been reset on this device.",
    resetNeedsConnection: "You need a connection to reset a synced account.",
    accountResetDone: "Your account has been reset.",
    accountResetFailed:
      "The reset couldn't be confirmed. We haven't deleted your local data.",
    signInFailed: "Couldn't sign in. Your local progress is still safe.",
    signedOut: "Signed out. You're now studying as a guest.",
    accountDeleted: "We deleted your account and study data. You're now studying as a guest.",
  },
};

export const messages: Record<Locale, Messages> = { es, en };

export function topicDisplayLabel(locale: Locale, topic: string): string {
  return (
    messages[locale].topics[topic] ??
    topic.charAt(0).toLocaleUpperCase(locale) + topic.slice(1)
  );
}
