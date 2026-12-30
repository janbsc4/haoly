import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";

import FlashcardApp from "../src/components/FlashcardApp";
import { appLoaded, clickTab, tabLabels, touchTab } from "../scripts/phone_check.mjs";
import { cardsInOnly, cardTexts } from "../src/lib/cardTexts";
import { unitKey } from "../src/lib/study";
import type {
  FavoriteEntry,
  Flashcard,
  ProgressEntry,
  StudyDirection,
} from "../src/types";

const card: Flashcard = {
  id: "FC001",
  tipo: "palabra",
  tema: "saludos",
  hanzi: "你好",
  pinyin: "nǐ hǎo",
  espanol: "hola",
  explicacion: "Un saludo básico.",
  ejemplo_hanzi: "你好！",
  ejemplo_pinyin: "Nǐ hǎo!",
  ejemplo_espanol: "¡Hola!",
  pagina: "1",
  etiquetas: "saludo;basico",
  nombres_propios: "",
  ingles: "",
  explicacion_ingles: "",
  ejemplo_ingles: "",
  etiquetas_ingles: "",
};

const secondCard: Flashcard = {
  ...card,
  id: "FC002",
  hanzi: "再见",
  pinyin: "zàijiàn",
  espanol: "adiós",
  explicacion: "Una despedida básica.",
};

const packs = [
  {
    id: "CP001",
    title: { es: "Primeros pasos", en: "First steps" },
    description: { es: "La base.", en: "The basics." },
    mark: "启",
    theme: "cinnabar" as const,
  },
  {
    id: "CP002",
    title: { es: "Saludos", en: "Greetings" },
    description: { es: "Para conversar.", en: "For conversation." },
    mark: "礼",
    theme: "jade" as const,
  },
];
const packIdByCardId = { FC001: "CP001", FC002: "CP002" };

function renderApp(cards: Flashcard[]) {
  return render(
    <FlashcardApp
      cards={cards}
      packs={[{
        id: "CP001",
        title: { es: "Cartas", en: "Cards" },
        description: { es: "Para practicar.", en: "For practice." },
        mark: "文",
        theme: "cinnabar",
      }]}
      packIdByCardId={Object.fromEntries(cards.map((item) => [item.id, "CP001"]))}
    />,
  );
}

function savedFavorite(favorite = true): FavoriteEntry {
  return {
    cardId: card.id,
    favorite,
    clientUpdatedAt: 123,
    serverUpdatedAt: null,
    schemaVersion: 1,
  };
}

function savedProgress(
  direction: StudyDirection,
  status: "learning" | "known",
): ProgressEntry {
  return {
    cardId: card.id,
    direction,
    status,
    clientUpdatedAt: direction === "hanzi-es" ? 123 : 124,
    serverUpdatedAt: null,
    schemaVersion: 1,
  };
}

/** Opens the menu of the card and returns the item. */
async function menuItem(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  await user.click(await screen.findByRole("button", { name: /^(Más opciones|More options)$/ }));
  return screen.getByRole("menuitem", { name });
}

/** The card on screen, which only its menu names. */
async function cardReference(user: ReturnType<typeof userEvent.setup>) {
  const button = screen.getByRole("button", { name: "Más opciones" });
  await user.click(button);
  const reference = document.querySelector(".card-reference")?.textContent;
  await user.click(button);
  return reference;
}

describe("FlashcardApp", () => {
  it("serves the known shell with placeholders for what loads with progress", () => {
    const page = document.createElement("div");
    page.innerHTML = renderToString(
      <FlashcardApp cards={[card, secondCard]} packs={packs} packIdByCardId={packIdByCardId} />,
    );
    document.body.append(page);
    const view = within(page);

    const tabs = view.getByRole("navigation", { name: "Modos de estudio" });
    expect(tabs).toHaveAttribute("inert");
    expect(within(tabs).getByRole("button", { name: "Estudiar" })).not.toHaveClass("is-active");
    expect(page.querySelectorAll(".count-skeleton")).toHaveLength(3);
    expect(page.querySelector(".avatar-skeleton")).not.toBeNull();
    expect(view.queryByRole("heading", { level: 1 })).toBeNull();

    const controls = page.querySelector(".study-controls");
    expect(controls).toHaveAttribute("inert");
    for (const name of ["Packs", "Buscar", "Filtros", "Tu progreso"]) {
      expect(within(controls as HTMLElement).getByRole("button", { name: new RegExp(name) })).toBeInTheDocument();
    }
    expect(view.getByText("Preparando tus cartas…")).toBeInTheDocument();
    page.remove();
  });

  it("opens Léi from the landing link and clears the fragment when returning to cards", async () => {
    window.history.replaceState(null, "", "/study/es/#conversation");
    try {
      const user = userEvent.setup();
      renderApp([card]);
      expect(await screen.findByRole("heading", { name: "Practica con Léi" })).toBeVisible();
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: /^Estudiar/ }));
      expect(window.location.hash).toBe("");
      expect(await screen.findByRole("button", { name: "Buscar" })).toBeVisible();
      expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("preserves screen-reader focus on the answer and next prompt during keyboard study", async () => {
    const user = userEvent.setup();
    const { container } = renderApp([card, secondCard]);
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    const answer = container.querySelector<HTMLElement>(".card-answer")!;
    expect(answer).toHaveAttribute("tabindex", "-1");
    expect(answer).toHaveAttribute("aria-labelledby", "answer-title");
    await waitFor(() => expect(answer).toHaveFocus());

    fireEvent.keyDown(answer, { code: "Space", key: " " });
    const prompt = container.querySelector<HTMLHeadingElement>(".card-prompt h2")!;
    expect(prompt).toHaveAttribute("tabindex", "-1");
    await waitFor(() => expect(prompt).toHaveFocus());
    expect(container.querySelector(".card-answer")).not.toBeInTheDocument();

    fireEvent.keyDown(prompt, { code: "Space", key: " " });
    await waitFor(() => expect(container.querySelector(".card-answer")).toHaveFocus());
  });

  it("expands search below the toolbar, focuses it, and toggles it closed", async () => {
    const user = userEvent.setup();
    const { container } = renderApp([card]);
    const trigger = await screen.findByRole("button", { name: "Buscar" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAttribute("aria-controls", "study-search");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();

    await user.click(trigger);
    const search = screen.getByRole("searchbox", { name: "Buscar en las cartas" });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(search).toHaveFocus();
    expect(container.querySelector("#study-search")).toContainElement(search);
    expect(container.querySelector(".study-toolbar")).not.toContainElement(search);

    await user.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("toggles search with the keyboard without resetting the revealed card or queue position", async () => {
    const user = userEvent.setup();
    const { container } = renderApp([card, secondCard]);
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    await user.click(screen.getByRole("button", { name: /La sabía/ }));
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    const answer = container.querySelector(".card-answer");
    const trigger = screen.getByRole("button", { name: "Buscar" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("searchbox")).toHaveFocus();
    await user.keyboard("{Escape}");

    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(container.querySelector(".card-answer")).toBe(answer);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
  });

  it("closes search with Escape without clearing its active query", async () => {
    const user = userEvent.setup();
    const { container } = renderApp([card, secondCard]);
    const trigger = await screen.findByRole("button", { name: "Buscar" });
    await user.click(trigger);
    const search = screen.getByRole("searchbox");
    await user.type(search, "adiós");
    await screen.findByText("Carta 1 de 2", { selector: ".session-progress span" });
    await user.keyboard("{Escape}");

    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAccessibleName("Buscar · 1");
    expect(trigger).toHaveClass("is-active");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "2");
    expect(container.querySelector(".card-answer")).not.toBeInTheDocument();

    await user.click(trigger);
    expect(search).toHaveValue("adiós");
    expect(search).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Borrar búsqueda" }));
    expect(trigger).toHaveAccessibleName("Buscar");
    expect(search).toHaveFocus();
  });

  it("opens and refocuses search with / without entering the shortcut in the query", async () => {
    const user = userEvent.setup();
    renderApp([card]);
    const trigger = await screen.findByRole("button", { name: "Buscar" });
    expect(trigger).toHaveAttribute("aria-keyshortcuts", "/");
    fireEvent.keyDown(window, { key: "/" });
    const search = screen.getByRole("searchbox");
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");

    document.querySelector<HTMLElement>(".card-prompt h2")!.focus();
    fireEvent.keyDown(window, { key: "/" });
    expect(search).toHaveFocus();
    await user.keyboard("/");
    expect(search).toHaveValue("/");
  });

  it("dismisses Filters with Escape without closing the expanded search", async () => {
    const user = userEvent.setup();
    renderApp([card]);
    const trigger = await screen.findByRole("button", { name: "Buscar" });
    await user.click(trigger);
    const filters = screen.getByRole("button", { name: "Filtros" });
    await user.click(filters);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(filters).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("searchbox")).toBeVisible();
  });

  it("uses one search clear control and returns focus after clearing", async () => {
    const user = userEvent.setup();
    const { container } = renderApp([card]);
    await user.click(await screen.findByRole("button", { name: "Buscar" }));
    const search = await screen.findByRole("searchbox", {
      name: "Buscar en las cartas",
    });

    expect(search).toHaveAttribute("type", "text");
    expect(container.querySelector("label.search-field")).not.toBeInTheDocument();

    await user.type(search, "hola");
    const clear = screen.getByRole("button", { name: "Borrar búsqueda" });
    expect(screen.getAllByRole("button", { name: "Borrar búsqueda" })).toHaveLength(1);

    await user.click(clear);

    expect(search).toHaveValue("");
    expect(search).toHaveFocus();
    expect(
      screen.queryByRole("button", { name: "Borrar búsqueda" }),
    ).not.toBeInTheDocument();
  });

  it("opens Save progress from the guest profile and restores focus when closed", async () => {
    const user = userEvent.setup();
    renderApp([card]);
    const profile = await screen.findByRole("button", { name: "Abrir menú de cuenta" });
    await user.click(profile);
    await user.click(screen.getByRole("menuitem", { name: "Guardar progreso" }));
    expect(await screen.findByRole("dialog", { name: "Guarda tu progreso" })).toBeVisible();
    expect(screen.getByText(/Inicia sesión para continuar/)).toBeVisible();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(profile).toHaveFocus();
  });

  it("supports the guest combined study flow and persists a decision", async () => {
    const user = userEvent.setup();
    renderApp([card]);

    expect(await screen.findByRole("heading", { name: "Estudiar", level: 1 })).toBeInTheDocument();
    expect(screen.getByText("Aprende Mucho Chino")).toBeInTheDocument();
    expect(
      screen.queryByText(/Cada carta se practica en dos sentidos/),
    ).not.toBeInTheDocument();
    const reveal = await screen.findByRole("button", { name: /Mostrar respuesta/ });
    await user.click(reveal);
    expect(screen.getByText("Un saludo básico.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /La sabía/ }));

    await waitFor(() => {
      expect(window.localStorage.getItem("yuwenke:guest-progress:v1")).toContain("learning");
    });
  });

  it("names the card and its pack only in the card's menu", async () => {
    const user = userEvent.setup();
    renderApp([card]);

    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    expect(screen.queryByText("FC001 · Cartas")).not.toBeInTheDocument();

    const menu = screen.getByRole("button", { name: "Más opciones" });
    await user.click(menu);
    expect(screen.getByText("FC001 · Cartas")).toBeInTheDocument();

    // Shortcuts would act on a card that the menu covers.
    await user.keyboard("3{Escape}");
    expect(screen.queryByText("FC001 · Cartas")).not.toBeInTheDocument();
    expect(menu).toHaveFocus();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");

    await user.click(menu);
    await user.click(screen.getByRole("heading", { level: 1 }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("takes a card that the learner already knows to Mastered before showing its answer", async () => {
    const user = userEvent.setup();
    renderApp([card]);
    await user.click(await menuItem(user, /Esta ya la sé/));
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
    const stored: { entries: Record<string, ProgressEntry> } = JSON.parse(
      window.localStorage.getItem("yuwenke:guest-progress:v1")!,
    );
    const [entry] = Object.values(stored.entries);
    expect(entry.status).toBe("known");
    // Saying so is not the same as having recalled it.
    expect(entry.streak).toBeUndefined();
  });

  it("moves a card to Mastered by itself on the third day it is recalled, and says so", async () => {
    const user = userEvent.setup();
    const recalled = { ...savedProgress("hanzi-meaning", "learning"), streak: 2, recallDays: ["2026-01-01", "2026-01-02"] };
    window.localStorage.setItem("yuwenke:guest-progress:v1", JSON.stringify({
      schemaVersion: 1,
      entries: {
        [unitKey(card.id, "hanzi-meaning")]: recalled,
        [unitKey(card.id, "meaning-hanzi")]: { ...recalled, direction: "meaning-hanzi", recallDays: ["2026-01-02"] },
      },
    }));
    renderApp([card]);
    for (let answered = 0; answered < 2; answered += 1) {
      const reveal = await screen.findByRole("button", { name: /Mostrar respuesta/ });
      const masters = document.querySelector(".prompt-hanzi") !== null;
      await user.click(reveal);
      await user.click(screen.getByRole("button", { name: /La sabía/ }));
      expect(screen.queryAllByText("La carta ha pasado a Dominadas.")).toHaveLength(masters ? 1 : 0);
    }
    expect((await screen.findByText("pasó a Dominadas")).closest("p")).toHaveTextContent("1");
    const { entries } = JSON.parse(window.localStorage.getItem("yuwenke:guest-progress:v1")!);
    expect(entries[unitKey(card.id, "hanzi-meaning")]).toMatchObject({ status: "known", streak: 3 });
    expect(entries[unitKey(card.id, "hanzi-meaning")]).not.toHaveProperty("recallDays");
    expect(entries[unitKey(card.id, "meaning-hanzi")]).toMatchObject({ status: "learning" });
    expect(entries[unitKey(card.id, "meaning-hanzi")].recallDays).toHaveLength(2);
  });

  it("does not render card metadata while retaining the study content", async () => {
    const user = userEvent.setup();
    const { container } = renderApp([card]);

    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));

    expect(screen.getByText("Un saludo básico.")).toBeInTheDocument();
    expect(screen.queryByText(/Notas:/)).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Etiquetas" })).not.toBeInTheDocument();
    expect(container.querySelector(".card-meta")).not.toBeInTheDocument();
    expect(container.querySelector(".tag-list")).not.toBeInTheDocument();
  });

  it("studies a concept as one Spanish question with a Spanish answer", async () => {
    const user = userEvent.setup();
    const conceptCard: Flashcard = {
      ...card,
      id: "FC133",
      tipo: "concepto",
      tema: "pronunciacion",
      hanzi: "每个音节最多一个声调符号",
      pinyin: "měi ge yīnjié zuìduō yí ge shēngdiào fúhào",
      espanol: "¿Cuántas marcas tonales puede haber por sílaba?",
      explicacion: "Solo puede haber una.",
      ejemplo_hanzi: "好",
      ejemplo_pinyin: "hǎo",
      ejemplo_espanol: "bien",
    };

    renderApp([conceptCard]);

    expect(
      await screen.findByRole("heading", {
        name: "¿Cuántas marcas tonales puede haber por sílaba?",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Concepto · Español")).toBeInTheDocument();
    expect(
      within(screen.getByRole("button", { name: /Estudiar/ })).getByText("1"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Mostrar respuesta/ }));
    expect(screen.getByText("Solo puede haber una.")).toBeInTheDocument();
    expect(screen.queryByText("Pinyin")).not.toBeInTheDocument();
    expect(screen.queryByText("Explicación")).not.toBeInTheDocument();
  });

  it("migrates a saved Discover preference to the combined Study view", async () => {
    const progress: ProgressEntry = {
      cardId: card.id,
      direction: "hanzi-es",
      status: "learning",
      clientUpdatedAt: 123,
      serverUpdatedAt: null,
      schemaVersion: 1,
    };
    window.localStorage.setItem(
      "yuwenke:guest-progress:v1",
      JSON.stringify({
        schemaVersion: 1,
        entries: { [unitKey(card.id, "hanzi-es")]: progress },
      }),
    );
    window.localStorage.setItem("yuwenke:last-view:v1", "discover");

    renderApp([card]);

    expect(await screen.findByRole("button", { name: /Estudiar/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("shows a useful empty state for mastered cards", async () => {
    const user = userEvent.setup();
    renderApp([card]);
    await screen.findByRole("button", { name: /Estudiar/ });
    await user.click(screen.getByRole("button", { name: /Dominadas/ }));
    expect(await screen.findByText("Aún no tienes cartas dominadas.")).toBeInTheDocument();
  });

  it("practices new and learning directions once each in one session", async () => {
    const user = userEvent.setup();
    const learning = savedProgress("hanzi-es", "learning");
    window.localStorage.setItem("yuwenke:guest-progress:v1", JSON.stringify({
      schemaVersion: 1,
      entries: { [unitKey(card.id, learning.direction)]: learning },
    }));
    renderApp([card]);
    for (let index = 0; index < 2; index += 1) {
      await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
      await user.click(screen.getByRole("button", { name: /La sabía/ }));
    }
    expect(await screen.findByText("Sesión completada")).toBeVisible();
    expect(screen.getByText("siguen en Estudiar")).toBeVisible();
    expect(screen.getByText("2 cartas disponibles para seguir estudiando.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Nueva sesión" })).toBeVisible();
    const stored = JSON.parse(window.localStorage.getItem("yuwenke:guest-progress:v1")!);
    expect(stored.entries[unitKey(card.id, "hanzi-meaning")].status).toBe("learning");
    expect(stored.entries[unitKey(card.id, "meaning-hanzi")].status).toBe("learning");
  });

  it("favorites a whole card, exposes both directions, and can remove it", async () => {
    const user = userEvent.setup();
    renderApp([card]);

    const addFavorite = await screen.findByRole("button", {
      name: "Añadir carta a favoritas",
    });
    expect(addFavorite).toHaveAttribute("aria-pressed", "false");
    await user.click(addFavorite);

    await waitFor(() => {
      expect(window.localStorage.getItem("yuwenke:guest-favorites:v1")).toContain(
        '"favorite":true',
      );
    });
    const studyTab = screen.getByRole("button", { name: /Estudiar/ });
    expect(studyTab).toHaveAttribute("aria-current", "page");
    expect(within(studyTab).getByText("2")).toBeInTheDocument();
    expect(window.localStorage.getItem("yuwenke:guest-progress:v1")).toBeNull();
    const favoritesTab = screen.getByRole("button", { name: /Favoritas/ });
    expect(within(favoritesTab).getByText("2")).toBeInTheDocument();
    await user.click(favoritesTab);

    const removeFavorite = await screen.findByRole("button", {
      name: "Quitar carta de favoritas",
    });
    expect(removeFavorite).toHaveAttribute("aria-pressed", "true");
    await user.click(removeFavorite);

    expect(
      await screen.findByText("Aún no tienes cartas favoritas."),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem("yuwenke:guest-favorites:v1")).toContain(
      '"favorite":false',
    );
  });

  it("restores a saved non-empty Favoritas view", async () => {
    window.localStorage.setItem(
      "yuwenke:guest-favorites:v1",
      JSON.stringify({
        schemaVersion: 1,
        entries: { FC001: savedFavorite() },
      }),
    );
    window.localStorage.setItem("yuwenke:last-view:v1", "favorites");

    renderApp([card]);

    expect(
      await screen.findByRole("button", { name: /Favoritas/ }),
    ).toHaveAttribute("aria-current", "page");
  });

  it.each([
    ["study", undefined],
    ["study", "learning"],
    ["mastered", "known"],
    ["favorites", undefined],
    ["favorites", "learning"],
    ["favorites", "known"],
  ] as const)("labels Continue and the actual status change in %s with %s progress", async (view, status) => {
    const user = userEvent.setup();
    if (status) {
      const entries = Object.fromEntries((["hanzi-meaning", "meaning-hanzi"] as const).map((direction) => [
        unitKey(card.id, direction), savedProgress(direction, status),
      ]));
      window.localStorage.setItem("yuwenke:guest-progress:v1", JSON.stringify({ schemaVersion: 1, entries }));
    }
    window.localStorage.setItem("yuwenke:guest-favorites:v1", JSON.stringify({
      schemaVersion: 1, entries: { FC001: savedFavorite() },
    }));
    window.localStorage.setItem("yuwenke:last-view:v1", view);
    renderApp([card]);
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    const primaryName = view === "study" ? /La sabía/ : /Continuar/;
    const primary = screen.getByRole("button", { name: primaryName });
    expect(primary).toHaveTextContent("Espacio");
    // Beside the answers only when it takes a mastered card back.
    const secondary = async () => status === "known"
      ? screen.getByRole("button", { name: /Pasar a Estudiar/ })
      : menuItem(user, /Esta ya la sé/);
    expect(await secondary()).toHaveTextContent("2");
    await user.keyboard("{Escape}");
    await user.click(primary);
    await waitFor(() => {
      const stored: { entries: Record<string, ProgressEntry> } = JSON.parse(window.localStorage.getItem("yuwenke:guest-progress:v1")!);
      const entries = Object.values(stored.entries);
      expect(entries.length).toBeGreaterThan(0);
      for (const item of entries) {
        expect(item.status).toBe(status === "known" ? "known" : "learning");
      }
    });
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    expect(screen.getByRole("button", { name: primaryName })).toBeInTheDocument();
    await user.click(await secondary());
    const tabs = within(screen.getByRole("navigation", { name: "Modos de estudio" }));
    await waitFor(() => {
      expect(within(tabs.getByRole("button", { name: /Estudiar/ })).getByText("1")).toBeInTheDocument();
      expect(within(tabs.getByRole("button", { name: /Dominadas/ })).getByText("1")).toBeInTheDocument();
      expect(within(tabs.getByRole("button", { name: /Favoritas/ })).getByText("2")).toBeInTheDocument();
    });
    const favorites = JSON.parse(window.localStorage.getItem("yuwenke:guest-favorites:v1")!);
    expect(favorites.entries.FC001.favorite).toBe(true);
    if (view === "mastered") expect(screen.getByText("pasó a Estudiar")).toBeVisible();
  });

  it("uses status-aware decisions while reviewing favorites", async () => {
    const user = userEvent.setup();
    const hanzi = savedProgress("hanzi-es", "known");
    const spanish = savedProgress("es-hanzi", "known");
    window.localStorage.setItem(
      "yuwenke:guest-progress:v1",
      JSON.stringify({
        schemaVersion: 1,
        entries: {
          [unitKey(card.id, hanzi.direction)]: hanzi,
          [unitKey(card.id, spanish.direction)]: spanish,
        },
      }),
    );
    window.localStorage.setItem(
      "yuwenke:guest-favorites:v1",
      JSON.stringify({
        schemaVersion: 1,
        entries: { FC001: savedFavorite() },
      }),
    );
    window.localStorage.setItem("yuwenke:last-view:v1", "favorites");

    renderApp([card]);
    await user.click(
      await screen.findByRole("button", { name: /Mostrar respuesta/ }),
    );

    expect(
      screen.getByRole("button", { name: /Continuar/ }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /Pasar a Estudiar/ }),
    );
    await waitFor(() => {
      expect(window.localStorage.getItem("yuwenke:guest-progress:v1")).toContain(
        '"status":"learning"',
      );
    });
  });

  it("does not show a false Study empty state with more than 200 units", async () => {
    const manyCards = Array.from({ length: 101 }, (_, index) => ({
      ...card,
      id: `FC${String(index + 1).padStart(3, "0")}`,
      hanzi: `词${index + 1}`,
      espanol: `palabra ${index + 1}`,
    }));

    renderApp(manyCards);

    expect(
      await screen.findByRole("button", { name: /Mostrar respuesta/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("No quedan cartas por estudiar en tus packs abiertos."),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("button", { name: /Estudiar/ })).getByText("202"),
    ).toBeInTheDocument();
  });

  it("reuses the persistent Packs button in the completed Study empty state", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      "yuwenke:guest-progress:v1",
      JSON.stringify({
        schemaVersion: 1,
        entries: {
          // Mastered just now, so no spaced review is due yet.
          [unitKey(card.id, "hanzi-es")]: { ...savedProgress("hanzi-es", "known"), clientUpdatedAt: Date.now() },
          [unitKey(card.id, "es-hanzi")]: { ...savedProgress("es-hanzi", "known"), clientUpdatedAt: Date.now() },
        },
      }),
    );

    renderApp([card]);
    await user.click(await screen.findByRole("button", { name: /Estudiar/ }));

    const emptyState = (await screen.findByText("No quedan cartas por estudiar en tus packs abiertos."))
      .closest<HTMLElement>(".empty-state");
    expect(emptyState).not.toBeNull();
    expect(within(emptyState!).getByRole("button", { name: "Packs" })).toHaveClass(
      "button",
      "pack-trigger",
    );
    expect(
      within(emptyState!).queryByRole("button", { name: "Ver todos los packs" }),
    ).not.toBeInTheDocument();
  });

  it("sprinkles a mastered card that is due for review into Study", async () => {
    const user = userEvent.setup();
    const key = unitKey(card.id, "hanzi-meaning");
    const masteredLongAgo = { ...savedProgress("hanzi-meaning", "known"), clientUpdatedAt: 123 };
    const masteredNow = { ...savedProgress("meaning-hanzi", "known"), clientUpdatedAt: Date.now() };
    window.localStorage.setItem(
      "yuwenke:guest-progress:v1",
      JSON.stringify({
        schemaVersion: 1,
        entries: { [key]: masteredLongAgo, [unitKey(card.id, "meaning-hanzi")]: masteredNow },
      }),
    );

    renderApp([card]);
    expect(await screen.findByText("Repaso · ya dominada")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Mostrar respuesta/ }));
    expect(screen.getByRole("button", { name: /Pasar a Estudiar/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Aún la sé/ }));

    const stored = JSON.parse(window.localStorage.getItem("yuwenke:guest-progress:v1")!);
    expect(stored.entries[key]).toMatchObject({ status: "known", reviewStage: 1 });
    expect(await screen.findByText("repasada, sigue dominada")).toBeVisible();
  });

  it("counts kept and returned cards correctly in the Mastered summary", async () => {
    const user = userEvent.setup();
    const entries = Object.fromEntries((["hanzi-meaning", "meaning-hanzi"] as const).map((direction) => [
      unitKey(card.id, direction), savedProgress(direction, "known"),
    ]));
    window.localStorage.setItem("yuwenke:guest-progress:v1", JSON.stringify({ schemaVersion: 1, entries }));
    window.localStorage.setItem("yuwenke:last-view:v1", "mastered");
    renderApp([card]);
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    await user.click(screen.getByRole("button", { name: /Continuar/ }));
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    await user.click(screen.getByRole("button", { name: /Continuar/ }));

    const summary = (await screen.findByText(/siguen dominadas/)).closest("p")!;
    expect(summary).toHaveTextContent("2siguen dominadas");
  });

  it("counts confirmed reviews separately in the Study summary", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      "yuwenke:guest-progress:v1",
      JSON.stringify({
        schemaVersion: 1,
        entries: {
          [unitKey(card.id, "hanzi-meaning")]: { ...savedProgress("hanzi-meaning", "known"), clientUpdatedAt: 123 },
          [unitKey(card.id, "meaning-hanzi")]: { ...savedProgress("meaning-hanzi", "known"), clientUpdatedAt: Date.now() },
        },
      }),
    );
    renderApp([card]);
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    await user.click(screen.getByRole("button", { name: /Aún la sé/ }));
    expect((await screen.findByText("repasada, sigue dominada")).closest("p")).toHaveTextContent("1");
    expect(screen.getByText("pasaron a Dominadas").closest("p")).toHaveTextContent("0");
  });

  it("asks whether the card was known and brings a missed card back later in the session", async () => {
    const user = userEvent.setup();
    renderApp([card, secondCard]);
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    const missedKey = await cardReference(user);
    expect(missedKey).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /No la sabía/ }));

    expect(await screen.findByText("Carta 2 de 5", { selector: ".session-progress span" })).toBeInTheDocument();
    const stored: { entries: Record<string, ProgressEntry> } = JSON.parse(
      window.localStorage.getItem("yuwenke:guest-progress:v1")!,
    );
    const [missed] = Object.values(stored.entries);
    expect(missed).toMatchObject({ status: "learning", lapses: 1 });
    expect(missed.streak).toBeUndefined();

    for (let position = 2; position <= 4; position += 1) {
      await user.click(screen.getByRole("button", { name: /Mostrar respuesta/ }));
      await user.click(screen.getByRole("button", { name: /La sabía/ }));
    }
    await user.click(screen.getByRole("button", { name: /Mostrar respuesta/ }));
    expect(screen.getByText("Carta 5 de 5", { selector: ".session-progress span" })).toBeInTheDocument();
    expect(await cardReference(user)).toBe(missedKey);
    await user.click(screen.getByRole("button", { name: /La sabía/ }));

    const after: { entries: Record<string, ProgressEntry> } = JSON.parse(
      window.localStorage.getItem("yuwenke:guest-progress:v1")!,
    );
    expect(Object.values(after.entries).filter((entry) => entry.lapses === 1)).toEqual([
      expect.objectContaining({ streak: 1 }),
    ]);
  });

  it("makes skipped Study cards available in the next session", async () => {
    const user = userEvent.setup();
    renderApp([card]);

    await user.click(await menuItem(user, /Saltar/));
    await user.click(await menuItem(user, /Saltar/));

    expect(await screen.findByText("Sesión completada")).toBeInTheDocument();
    expect(screen.getByText("2 cartas disponibles para seguir estudiando.")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Ir a Estudiar" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Ver dominadas" }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Nueva sesión" }),
    );
    expect(await menuItem(user, /Saltar/)).toBeInTheDocument();
  });

  it("offers another combined session after practicing learning cards", async () => {
    const user = userEvent.setup();
    const hanzi = savedProgress("hanzi-es", "learning");
    const spanish = savedProgress("es-hanzi", "learning");
    window.localStorage.setItem(
      "yuwenke:guest-progress:v1",
      JSON.stringify({
        schemaVersion: 1,
        entries: {
          [unitKey(card.id, hanzi.direction)]: hanzi,
          [unitKey(card.id, spanish.direction)]: spanish,
        },
      }),
    );

    renderApp([card]);

    for (let index = 0; index < 2; index += 1) {
      await user.click(
        await screen.findByRole("button", { name: /Mostrar respuesta/ }),
      );
      await user.click(
        screen.getByRole("button", { name: /La sabía/ }),
      );
    }

    expect(await screen.findByText("Sesión completada")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Ir a Estudiar" }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Nueva sesión" }),
    );
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Estudiar/ })).toHaveAttribute(
        "aria-current",
        "page",
      );
    });
  });

  it("uses successive Space presses to reveal, continue practicing, and advance", async () => {
    const { container } = renderApp([card, secondCard]);
    const reveal = await screen.findByRole("button", { name: /Mostrar respuesta/ });
    expect(reveal).toHaveAttribute("aria-keyshortcuts", "Space");

    fireEvent.keyDown(window, { code: "Space", key: " " });
    const continueButton = await screen.findByRole("button", { name: /La sabía/ });
    expect(continueButton).toHaveTextContent("Espacio");
    expect(continueButton).toHaveAttribute("aria-keyshortcuts", "Space");
    fireEvent.keyDown(window, { key: "9" });
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");

    fireEvent.keyDown(window, { code: "Space", key: " " });
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
    expect(container.querySelector(".card-answer")).not.toBeInTheDocument();
    await waitFor(() => expect(window.localStorage.getItem("yuwenke:guest-progress:v1")).toContain("learning"));
    await waitFor(() => expect(container.querySelector(".card-prompt h2")).toHaveFocus());

    fireEvent.keyDown(document.activeElement!, { code: "Space", key: " " });
    await waitFor(() => expect(container.querySelector(".card-answer")).toHaveFocus());
    fireEvent.keyDown(document.activeElement!, { code: "Space", key: " " });
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "3");
    expect(container.querySelector(".card-answer")).not.toBeInTheDocument();
  });

  it("does not reveal or advance on held-Space repeats", async () => {
    const { container } = renderApp([card, secondCard]);
    await screen.findByRole("button", { name: /Mostrar respuesta/ });
    const repeat = () => fireEvent.keyDown(window, { code: "Space", key: " ", repeat: true });
    repeat();
    expect(container.querySelector(".card-answer")).not.toBeInTheDocument();
    fireEvent.keyDown(window, { code: "Space", key: " " });
    expect(container.querySelector(".card-answer")).toBeInTheDocument();
    repeat();
    repeat();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    expect(container.querySelector(".card-answer")).toBeInTheDocument();

    fireEvent.keyUp(window, { code: "Space", key: " " });
    fireEvent.keyDown(window, { code: "Space", key: " " });
    repeat();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
    expect(container.querySelector(".card-answer")).not.toBeInTheDocument();
  });

  it("leaves modified Space, text entry, and focused buttons to their normal behavior", async () => {
    const user = userEvent.setup();
    const { container } = renderApp([card, secondCard]);
    await screen.findByRole("button", { name: /Mostrar respuesta/ });
    for (const modifier of ["altKey", "ctrlKey", "metaKey", "shiftKey"]) {
      fireEvent.keyDown(window, { code: "Space", key: " ", [modifier]: true });
    }
    expect(container.querySelector(".card-answer")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Buscar" }));
    const search = screen.getByRole("searchbox", { name: "Buscar en las cartas" });
    await user.click(search);
    await user.keyboard(" ");
    expect(search).toHaveValue(" ");
    expect(container.querySelector(".card-answer")).not.toBeInTheDocument();

    const reveal = await screen.findByRole("button", { name: /Mostrar respuesta/ });
    reveal.focus();
    expect(reveal).toHaveFocus();
    await user.keyboard(" ");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "1");
    expect(container.querySelector(".card-answer")).toBeInTheDocument();
    const primary = screen.getByRole("button", { name: /La sabía/ });
    primary.focus();
    await user.keyboard(" ");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
    expect(container.querySelector(".card-answer")).not.toBeInTheDocument();
  });

  it("explains the study flow in an accessible dialog and restores focus", async () => {
    const user = userEvent.setup();
    renderApp([card]);
    const profile = await screen.findByRole("button", { name: "Abrir menú de cuenta" });
    await user.click(profile);
    const trigger = screen.getByRole("menuitem", { name: "¿Cómo funciona?" });

    await user.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Cómo funciona Haoly" });
    expect(dialog).toBeInTheDocument();
    expect(
      screen.getByText(/Los conceptos plantean una sola pregunta en español/),
    ).toBeInTheDocument();
    expect(screen.getByText(/nombres propios se muestran/)).toBeInTheDocument();
    expect(screen.getByText(/Marca una carta con la estrella/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cerrar explicación" })).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(dialog).not.toBeInTheDocument();
    expect(profile).toHaveFocus();
  });

  it("keeps filters in one dialog and returns focus to the filter control", async () => {
    const user = userEvent.setup();
    renderApp([card, { ...secondCard, tipo: "concepto" }]);

    const filterButton = await screen.findByRole("button", { name: "Filtros" });
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(filterButton).toHaveAttribute("aria-expanded", "false");
    await user.click(filterButton);
    const filters = screen.getByRole("dialog", { name: "Filtrar cartas" });
    expect(screen.getAllByRole("combobox")).toHaveLength(2);
    expect(filterButton).toHaveAttribute("aria-expanded", "true");
    await user.selectOptions(
      within(filters).getByRole("combobox", { name: "Tipo" }),
      "concepto",
    );
    await user.click(within(filters).getByRole("button", { name: "Aplicar filtros" }));

    expect(screen.queryByRole("dialog", { name: "Filtrar cartas" })).not.toBeInTheDocument();
    expect(await screen.findByText("Concepto · Español")).toBeInTheDocument();
    expect(filterButton).toHaveAccessibleName("Filtros · 1");
    expect(filterButton).toHaveTextContent(/^1$/);
    await waitFor(() => expect(filterButton).toHaveFocus());
  });

  it("dismisses filters from the backdrop and returns focus to the filter control", async () => {
    const user = userEvent.setup();
    renderApp([card, secondCard]);
    const filterButton = await screen.findByRole("button", { name: "Filtros" });
    await user.click(filterButton);
    const filters = screen.getByRole("dialog", { name: "Filtrar cartas" });

    fireEvent.click(filters, { clientX: -1, clientY: -1 });

    expect(filters).not.toBeInTheDocument();
    expect(filterButton).toHaveFocus();
  });

  it("keeps Packs left of the grouped Search, Filters and progress icons below the heading, and Skip in the card's menu", async () => {
    const user = userEvent.setup();
    const { container } = renderApp([card, secondCard]);
    await screen.findByRole("button", { name: /Mostrar respuesta/ });
    const heading = container.querySelector(".study-heading")!;
    const decisions = container.querySelector(".decision-area")!;

    expect(within(heading as HTMLElement).queryByRole("button")).not.toBeInTheDocument();
    const toolbar = container.querySelector<HTMLElement>(".study-toolbar")!;
    expect(within(toolbar).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Packs", "", "", "",
    ]);
    const actions = container.querySelector<HTMLElement>(".study-toolbar-actions")!;
    for (const [index, name] of ["Buscar", "Filtros", "Tu progreso"].entries()) {
      const button = within(actions).getAllByRole("button")[index];
      expect(button).toHaveAccessibleName(name);
      // The icon has no visible text, so a mouse gets its name as a tooltip.
      expect(button).toHaveAttribute("title", name);
    }
    await user.click(screen.getByRole("button", { name: /Mostrar respuesta/ }));
    expect(within(decisions as HTMLElement).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "No la sabía1", "La sabíaEspacio",
    ]);
    await user.click(await menuItem(user, /Saltar/));
    expect(await screen.findByText("Carta 2 de 4", { selector: ".session-progress span" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Respuesta" })).not.toBeInTheDocument();
  });

  it("sets the optional move apart from the answers, except when it answers a review", async () => {
    const user = userEvent.setup();
    const answers = () =>
      [...document.querySelectorAll(".decision-buttons button")].map((button) => button.textContent);
    const longAgo = { ...savedProgress("hanzi-meaning", "known"), clientUpdatedAt: 123, reviewStage: 0, resetAt: 0, schemaVersion: 2 };
    window.localStorage.setItem("yuwenke:guest-progress:v1", JSON.stringify({
      schemaVersion: 1,
      entries: { [unitKey(card.id, "hanzi-meaning")]: longAgo },
    }));
    renderApp([card]);

    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    expect(answers()).toEqual(["No la sabía1", "La sabíaEspacio"]);
    expect(document.querySelector(".move-button")).toBeNull();

    await user.click(screen.getByRole("button", { name: /La sabía/ }));
    expect(await screen.findByText("Repaso · ya dominada")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Mostrar respuesta/ }));
    expect(answers()).toEqual(["Pasar a Estudiar2", "Aún la séEspacio"]);
    expect(document.querySelector(".move-button")).toBeNull();

    await user.click(screen.getByRole("button", { name: /^Dominadas/ }));
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    expect(answers()).toEqual(["ContinuarEspacio"]);
    expect(document.querySelector(".move-button")).toHaveTextContent("Pasar a Estudiar2");
  });

  it("preserves the revealed card when filter changes are cancelled", async () => {
    const user = userEvent.setup();
    renderApp([card, secondCard]);
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    const prompt = screen.getByRole("heading", { level: 2 }).textContent;
    const filterButton = screen.getByRole("button", { name: "Filtros" });

    await user.click(filterButton);
    const dialog = screen.getByRole("dialog", { name: "Filtrar cartas" });
    await user.selectOptions(within(dialog).getByRole("combobox", { name: "Tipo" }), "concepto");
    await user.keyboard("{Escape}");

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(prompt);
    expect(screen.getByRole("region", { name: "Respuesta" })).toBeInTheDocument();
    expect(filterButton).toHaveAccessibleName("Filtros");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuemax", "4");

    await user.click(filterButton);
    expect(within(screen.getByRole("dialog")).getByRole("combobox", { name: "Tipo" })).toHaveValue("all");
    await user.selectOptions(within(screen.getByRole("dialog")).getByRole("combobox", { name: "Tipo" }), "concepto");
    await user.click(screen.getByRole("button", { name: "Cerrar filtros" }));
    expect(screen.getByRole("region", { name: "Respuesta" })).toBeInTheDocument();
  });

  function studyOnly(direction: StudyDirection) {
    const other = direction === "hanzi-meaning" ? "meaning-hanzi" : "hanzi-meaning";
    const known = savedProgress(other, "known");
    window.localStorage.setItem("yuwenke:guest-progress:v1", JSON.stringify({
      schemaVersion: 1, entries: { [unitKey(card.id, other)]: known },
    }));
  }

  it("shows pinyin under a Chinese prompt until the profile menu turns it off", async () => {
    const user = userEvent.setup();
    studyOnly("hanzi-meaning");
    const { container, unmount } = renderApp([card]);

    expect(await screen.findByRole("heading", { name: "你好" })).toBeInTheDocument();
    expect(container.querySelector(".card-prompt .prompt-pinyin")).toHaveTextContent("nǐ hǎo");

    await user.click(screen.getByRole("button", { name: "Abrir menú de cuenta" }));
    const toggle = screen.getByRole("menuitemcheckbox", { name: "Pinyin en la pregunta" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(container.querySelector(".prompt-pinyin")).toBeNull();
    expect(window.localStorage.getItem("yuwenke:prompt-pinyin:v1")).toBe("off");

    unmount();
    const remounted = renderApp([card]);
    expect(await screen.findByRole("heading", { name: "你好" })).toBeInTheDocument();
    expect(remounted.container.querySelector(".prompt-pinyin")).toBeNull();
  });

  it("keeps pinyin out of a Spanish prompt so it cannot give away the answer", async () => {
    studyOnly("meaning-hanzi");
    const { container } = renderApp([card]);

    expect(await screen.findByRole("heading", { name: "hola" })).toBeInTheDocument();
    expect(container.querySelector(".prompt-pinyin")).toBeNull();
  });

  it("highlights proper names in Hanzi, pinyin, and Spanish", async () => {
    const user = userEvent.setup();
    const namedCard: Flashcard = {
      ...card,
      hanzi: "我叫小明。",
      pinyin: "Wǒ jiào Xiǎomíng.",
      espanol: "Me llamo Xiaoming.",
      ejemplo_hanzi: "小明",
      ejemplo_pinyin: "Xiǎomíng",
      ejemplo_espanol: "Xiaoming",
      nombres_propios: "小明;Xiǎomíng;Xiaoming",
    };
    const { container } = renderApp([namedCard]);

    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    const highlighted = [...container.querySelectorAll(".proper-name")].map(
      (element) => element.textContent,
    );

    expect(highlighted).toContain("小明");
    expect(highlighted).toContain("Xiǎomíng");
    expect(highlighted).toContain("Xiaoming");
  });

  it("gates unseen units and opens any pack with confirmation", async () => {
    const user = userEvent.setup();
    render(
      <FlashcardApp
        cards={[card, secondCard]}
        packs={packs}
        packIdByCardId={packIdByCardId}
      />,
    );

    expect(
      within(await screen.findByRole("button", { name: /Estudiar/ })).getByText("2"),
    ).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Progreso de la sesión" })).toHaveAttribute(
      "aria-valuemax",
      "2",
    );
    const packsButton = screen.getByRole("button", { name: "Packs" });
    await user.click(packsButton);
    expect(packsButton).toHaveClass("is-opening");
    expect(packsButton).toBeDisabled();
    const panel = await screen.findByRole("dialog", { name: "Packs de cartas" });
    expect(within(panel).getAllByText("2 cartas")).toHaveLength(2);
    // The first pack is open, so its card shows; the next one is still sealed.
    expect(panel.querySelectorAll(".booster-pack--opened")).toHaveLength(1);
    expect(panel.querySelectorAll(".booster-pack--sealed")).toHaveLength(1);
    expect(within(panel).getByRole("heading", { name: "Por abrir" })).toBeInTheDocument();
    expect(within(panel).getByRole("heading", { name: "Abiertos" })).toBeInTheDocument();
    expect(
      within(panel).getByRole("article", { name: /^Primeros pasos, abierto:/ }),
    ).toBeInTheDocument();

    await user.click(within(panel).getByRole("button", { name: /^Abrir Saludos:/ }));
    const confirmation = screen.getByRole("dialog", { name: "Abrir Saludos" });
    expect(confirmation.tagName).toBe("DIALOG");
    expect(confirmation).toHaveAttribute("open");
    await user.click(
      within(confirmation).getByRole("button", { name: "Abrir «Saludos»" }),
    );

    expect(confirmation).toHaveAttribute("aria-busy", "true");
    expect(within(confirmation).getByRole("button", { name: "Cancelar" })).toBeDisabled();
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(confirmation, { clientX: -1, clientY: -1 });
    expect(screen.getByRole("dialog", { name: "Abrir Saludos" })).toBeInTheDocument();

    await waitFor(() => {
      expect(
        within(screen.getByRole("button", { name: /Estudiar/ })).getByText("4"),
      ).toBeInTheDocument();
      expect(screen.getByRole("progressbar", { name: "Progreso de la sesión" })).toHaveAttribute(
        "aria-valuemax",
        "4",
      );
    }, { timeout: 1500 });
  });

  it("starts studying when a pack is opened with nothing left to study", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduced-motion"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const user = userEvent.setup();
    const mastered = (["hanzi-meaning", "meaning-hanzi"] as const).map((direction) => [
      unitKey(card.id, direction), { ...savedProgress(direction, "known"), clientUpdatedAt: Date.now() },
    ]);
    window.localStorage.setItem("yuwenke:guest-progress:v1", JSON.stringify({ schemaVersion: 1, entries: Object.fromEntries(mastered) }));
    render(<FlashcardApp cards={[card, secondCard]} packs={packs} packIdByCardId={packIdByCardId} />);
    const empty = (await screen.findByText("No quedan cartas por estudiar en tus packs abiertos.")).closest<HTMLElement>(".empty-state")!;
    await user.click(within(empty).getByRole("button", { name: "Packs" }));
    await user.click(await screen.findByRole("button", { name: /^Abrir Saludos:/ }));
    await user.click(screen.getByRole("button", { name: "Abrir «Saludos»" }));
    expect(await screen.findByText("Carta 1 de 2", { selector: ".session-progress span" })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("cancels a selected booster without opening it", async () => {
    const user = userEvent.setup();
    render(
      <FlashcardApp
        cards={[card, secondCard]}
        packs={packs}
        packIdByCardId={packIdByCardId}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Packs" }));
    await user.click(await screen.findByRole("button", { name: /^Abrir Saludos:/ }));
    await user.click(
      within(screen.getByRole("dialog", { name: "Abrir Saludos" })).getByRole(
        "button",
        { name: "Cancelar" },
      ),
    );

    expect(screen.queryByRole("dialog", { name: "Abrir Saludos" })).not.toBeInTheDocument();
    expect(window.localStorage.getItem("yuwenke:guest-card-packs:v1") ?? "").not.toContain("CP002");
  });

  it("opens immediately when reduced motion is requested", async () => {
    const originalMatchMedia = window.matchMedia?.bind(window);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        addListener: () => undefined,
        removeListener: () => undefined,
        dispatchEvent: () => false,
      }),
    });

    try {
      const user = userEvent.setup();
      render(
        <FlashcardApp
          cards={[card, secondCard]}
          packs={packs}
          packIdByCardId={packIdByCardId}
        />,
      );

      await user.click(screen.getByRole("button", { name: "Packs" }));
      await user.click(await screen.findByRole("button", { name: /^Abrir Saludos:/ }));
      await user.click(screen.getByRole("button", { name: "Abrir «Saludos»" }));

      await waitFor(() => {
        expect(screen.queryByRole("dialog", { name: "Abrir Saludos" })).not.toBeInTheDocument();
      });
      expect(window.localStorage.getItem("yuwenke:guest-card-packs:v1")).toContain("CP002");
    } finally {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });

  it("suggests the first unopened pack after mastering an open pack", async () => {
    const user = userEvent.setup();
    render(
      <FlashcardApp
        cards={[card, secondCard]}
        packs={packs}
        packIdByCardId={packIdByCardId}
      />,
    );

    for (let index = 0; index < 2; index += 1) {
      await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
      await user.click(await menuItem(user, /Esta ya la sé/));
    }

    expect(await screen.findByText("Sesión completada")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Saludos" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Abrir «Saludos»" }),
    ).toBeInTheDocument();
    const suggestion = screen.getByRole("heading", { level: 3, name: "Saludos" })
      .closest<HTMLElement>(".pack-suggestion");
    expect(suggestion).not.toBeNull();
    expect(within(suggestion!).getByRole("button", { name: "Packs" })).toHaveClass(
      "button",
      "pack-trigger",
    );

    await user.click(screen.getByRole("button", { name: "Abrir «Saludos»" }));
    await user.click(
      within(screen.getByRole("dialog", { name: "Abrir Saludos" })).getByRole(
        "button",
        { name: "Abrir «Saludos»" },
      ),
    );
    await waitFor(() => {
      expect(screen.getByRole("progressbar", { name: "Progreso de la sesión" })).toHaveAttribute(
        "aria-valuenow",
        "3",
      );
    }, { timeout: 1500 });
  });

  it("preserves a non-Study view after opening a pack and offers a direct action", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      "yuwenke:guest-progress:v1",
      JSON.stringify({
        schemaVersion: 1,
        entries: {
          [unitKey(card.id, "hanzi-es")]: savedProgress("hanzi-es", "learning"),
        },
      }),
    );
    render(
      <FlashcardApp
        cards={[card, secondCard]}
        packs={packs}
        packIdByCardId={packIdByCardId}
      />,
    );

    expect(await screen.findByRole("button", { name: /Estudiar/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await user.click(screen.getByRole("button", { name: /Favoritas/ }));
    await user.click(screen.getByRole("button", { name: "Packs" }));
    await user.click(await screen.findByRole("button", { name: /^Abrir Saludos:/ }));
    await user.click(
      within(screen.getByRole("dialog", { name: "Abrir Saludos" })).getByRole(
        "button",
        { name: "Abrir «Saludos»" },
      ),
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Favoritas/ })).toHaveAttribute(
        "aria-current",
        "page",
      );
      expect(
        within(screen.getByRole("dialog", { name: "Packs de cartas" })).getByRole(
          "button",
          { name: "Ir a Estudiar" },
        ),
      ).toBeInTheDocument();
    }, { timeout: 1500 });
  });

  it("resets guest study data locally while keeping the first pack open", async () => {
    const user = userEvent.setup();
    render(
      <FlashcardApp
        cards={[card, secondCard]}
        packs={packs}
        packIdByCardId={packIdByCardId}
      />,
    );
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    await user.click(screen.getByRole("button", { name: /La sabía/ }));
    expect(window.localStorage.getItem("yuwenke:guest-progress:v1")).toContain("learning");

    await user.click(screen.getByRole("button", { name: "Packs" }));
    await user.click(await screen.findByRole("button", { name: "Restablecer estudio" }));
    const dialog = screen.getByRole("dialog", { name: "Restablecer estudio" });
    await user.click(
      within(dialog).getByRole("button", { name: "Borrar progreso y restablecer" }),
    );

    await waitFor(() => {
      expect(window.localStorage.getItem("yuwenke:guest-progress:v1")).toBeNull();
    });
    expect(window.localStorage.getItem("yuwenke:guest-card-packs:v1")).toContain(
      '"openPackIds":["CP001"]',
    );
  });
});

describe("FlashcardApp as the phone browser checks drive it", () => {
  it("keeps the tab bar inert until progress loads, so the check waits for it", () => {
    const page = document.createElement("div");
    page.innerHTML = renderToString(
      <FlashcardApp cards={[card, secondCard]} packs={packs} packIdByCardId={packIdByCardId} />,
    );
    document.body.append(page);
    try {
      expect(appLoaded()).toBe(false);
    } finally {
      page.remove();
    }
  });

  it("reads every tab's label and switches tabs with a touch, then a click", async () => {
    renderApp([card]);
    await waitFor(() => expect(appLoaded()).toBe(true));
    expect(tabLabels()).toEqual(["Estudiar", "Dominadas", "Favoritas", "Escucha", "Conversa"]);

    touchTab(1);
    clickTab(1);
    const tabs = screen.getByRole("navigation", { name: "Modos de estudio" });
    await waitFor(() => expect(within(tabs).getByRole("button", { name: /Dominadas/ })).toHaveAttribute("aria-current", "page"));
  });
});

describe("FlashcardApp localization", () => {
  const bilingualCard: Flashcard = {
    ...card,
    ingles: "hello",
    explicacion_ingles: "A basic greeting.",
    ejemplo_ingles: "Hello!",
    etiquetas_ingles: "greeting",
  };

  function renderLocalizedApp(cards: Flashcard[], initialLocale: "es" | "en") {
    return render(
      <FlashcardApp
        cards={cards}
        packs={[{
          id: "CP001",
          title: { es: "Cartas", en: "Cards" },
          description: { es: "Para practicar.", en: "For practice." },
          mark: "文",
          theme: "cinnabar",
        }]}
        packIdByCardId={Object.fromEntries(cards.map((item) => [item.id, "CP001"]))}
        initialLocale={initialLocale}
      />,
    );
  }

  it("renders English interface copy and card content in the English locale", async () => {
    const user = userEvent.setup();
    renderLocalizedApp([bilingualCard], "en");

    expect(await screen.findByText("Learn Lots of Chinese")).toBeInTheDocument();
    expect(screen.queryByText("Aprende Mucho Chino")).not.toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Search" }));
    expect(screen.getByRole("searchbox", { name: "Search the cards" })).toHaveFocus();
    expect(screen.getByRole("button", { name: /Show answer/ })).toBeInTheDocument();
    expect(document.querySelector(".direction-badge")?.textContent).toContain("English");

    await user.click(screen.getByRole("button", { name: /Show answer/ }));
    expect(screen.getByText("A basic greeting.")).toBeInTheDocument();
    expect(screen.getByText("Hello!")).toBeInTheDocument();
    expect(screen.getByText("Explanation")).toBeInTheDocument();
    const primary = screen.getByRole("button", { name: /Got it/ });
    expect(primary).toHaveTextContent("Space");
    expect(primary).toHaveAttribute("aria-keyshortcuts", "Space");
    expect(await menuItem(user, /I already know this/)).toHaveTextContent("2");
    expect(screen.getByText("FC001 · Cards")).toBeInTheDocument();
  });

  it("moves the card to Study without navigating away from Mastered in English", async () => {
    const user = userEvent.setup();
    const known = savedProgress("hanzi-meaning", "known");
    window.localStorage.setItem("yuwenke:guest-progress:v1", JSON.stringify({
      schemaVersion: 1, entries: { [unitKey(card.id, known.direction)]: known },
    }));
    window.localStorage.setItem("yuwenke:last-view:v1", "mastered");
    renderLocalizedApp([bilingualCard], "en");
    await user.click(await screen.findByRole("button", { name: /Show answer/ }));
    expect(screen.getByRole("button", { name: /Continue/ })).toBeInTheDocument();
    const secondary = screen.getByRole("button", { name: /Move to Study/ });
    expect(secondary).toHaveTextContent("2");
    await user.click(secondary);
    expect(await screen.findByText("moved to Study")).toBeVisible();
    expect(screen.getByRole("button", { name: /Mastered/ })).toHaveAttribute("aria-current", "page");
    const stored = JSON.parse(window.localStorage.getItem("yuwenke:guest-progress:v1")!);
    expect(stored.entries[unitKey(card.id, known.direction)].status).toBe("learning");
  });

  it("highlights English proper names in study content", async () => {
    const user = userEvent.setup();
    const countryCard: Flashcard = {
      ...bilingualCard,
      id: "FC067",
      hanzi: "日本",
      pinyin: "Rìběn",
      espanol: "Japón",
      ingles: "Japan",
      ejemplo_hanzi: "日本",
      ejemplo_pinyin: "Rìběn",
      ejemplo_espanol: "Japón",
      ejemplo_ingles: "Japan",
      nombres_propios: "日本;Rìběn;Japón;Japan",
    };
    renderLocalizedApp([countryCard], "en");

    await user.click(await screen.findByRole("button", { name: /Show answer/ }));
    expect(
      screen.getAllByText("Japan").some((element) =>
        element.classList.contains("proper-name"),
      ),
    ).toBe(true);
  });

  it("studies a concept as one English question with an English answer", async () => {
    const user = userEvent.setup();
    const conceptCard: Flashcard = {
      ...card,
      id: "FC133",
      tipo: "concepto",
      tema: "pronunciacion",
      hanzi: "每个音节最多一个声调符号",
      pinyin: "měi ge yīnjié zuìduō yí ge shēngdiào fúhào",
      espanol: "¿Cuántas marcas tonales puede haber por sílaba?",
      explicacion: "Solo puede haber una.",
      ejemplo_hanzi: "好",
      ejemplo_pinyin: "hǎo",
      ejemplo_espanol: "bien",
      ingles: "How many tone marks can there be per syllable?",
      explicacion_ingles: "Only one.",
      ejemplo_ingles: "good",
    };

    renderLocalizedApp([conceptCard], "en");

    expect(
      await screen.findByRole("heading", {
        name: "How many tone marks can there be per syllable?",
      }),
    ).toBeInTheDocument();
    expect(screen.getByText("Concept · English")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Show answer/ }));
    expect(screen.getByText("Only one.")).toBeInTheDocument();
    expect(screen.queryByText("Explanation")).not.toBeInTheDocument();
  });

  it("searches only the active locale's content", async () => {
    const user = userEvent.setup();
    renderLocalizedApp([bilingualCard], "en");
    await user.click(await screen.findByRole("button", { name: "Search" }));
    const search = await screen.findByRole("searchbox", { name: "Search the cards" });

    await user.type(search, "hola");
    expect(
      await screen.findByText("No cards match these filters."),
    ).toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "hello");
    expect(
      await screen.findByRole("button", { name: /Show answer/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("No cards match these filters."),
    ).not.toBeInTheDocument();
  });

  it("switches locale in place, preserving filters, queue position, and revealed state", async () => {
    const user = userEvent.setup();
    renderLocalizedApp([bilingualCard], "es");

    await user.click(await screen.findByRole("button", { name: "Buscar" }));
    const search = await screen.findByRole("searchbox", { name: "Buscar en las cartas" });
    await user.type(search, "ni");
    const promptBeforeSwitch = document.querySelector(".card-prompt h2")?.textContent;
    expect(promptBeforeSwitch).toBeTruthy();

    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    expect(screen.getByText("Un saludo básico.")).toBeInTheDocument();
    expect(screen.getAllByText(/Carta 1 de 2/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Abrir menú de cuenta" }));
    await user.click(screen.getByRole("menuitemradio", { name: "English" }));

    expect(await screen.findByText("A basic greeting.")).toBeInTheDocument();
    expect(screen.queryByText("Un saludo básico.")).not.toBeInTheDocument();
    expect(screen.getAllByText(/Card 1 of 2/).length).toBeGreaterThan(0);
    expect(screen.getByRole("searchbox", { name: "Search the cards" })).toHaveValue("ni");
    expect(document.querySelector(".card-prompt h2")).toHaveTextContent(
      promptBeforeSwitch === "hola" ? "hello" : promptBeforeSwitch!,
    );
    expect(window.location.pathname).toBe("/study/en/");
    expect(document.documentElement.lang).toBe("en");
    expect(window.localStorage.getItem("yuwenke:locale:v1")).toBe("en");
    expect(screen.getByRole("menuitemradio", { name: "English" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("fetches the other language's cards to switch, and stays in this one while it cannot", async () => {
    const user = userEvent.setup();
    const answer = vi.fn<() => Promise<Response>>().mockRejectedValue(new TypeError("offline"));
    vi.stubGlobal("fetch", answer);
    try {
      renderLocalizedApp(cardsInOnly("es", [bilingualCard]), "es");
      await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
      await user.click(screen.getByRole("button", { name: "Abrir menú de cuenta" }));
      await user.click(screen.getByRole("menuitemradio", { name: "English" }));
      expect(answer).toHaveBeenCalled();
      expect(screen.getByText("Un saludo básico.")).toBeInTheDocument();
      expect(window.localStorage.getItem("yuwenke:locale:v1")).toBeNull();

      answer.mockImplementation(async () => Response.json(cardTexts([bilingualCard], "en")));
      await user.click(screen.getByRole("menuitemradio", { name: "English" }));
      expect(await screen.findByText("A basic greeting.")).toBeInTheDocument();
      expect(window.location.pathname).toBe("/study/en/");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("follows browser history when navigating back to another locale", async () => {
    const user = userEvent.setup();
    renderLocalizedApp([bilingualCard], "es");

    await user.click(await screen.findByRole("button", { name: "Abrir menú de cuenta" }));
    await user.click(screen.getByRole("menuitemradio", { name: "English" }));
    expect(await screen.findByRole("button", { name: "Search" })).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();

    window.history.pushState(null, "", "/study/es/");
    fireEvent(window, new Event("popstate"));

    expect(
      await screen.findByRole("button", { name: "Buscar" }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("es");
    expect(window.localStorage.getItem("yuwenke:locale:v1")).toBe("es");
  });
});

it("opens conversation without letting study shortcuts change the hidden flashcard", async () => {
  renderApp([card]);
  const before = screen.getByRole("heading", { level: 2 }).textContent;
  await userEvent.click(screen.getByRole("button", { name: "Conversa" }));
  expect(await screen.findByRole("main", { name: "Practica con Léi" })).toBeVisible();
  fireEvent.keyDown(window, { key: "3" });
  fireEvent.keyDown(window, { code: "Space" });
  await userEvent.click(screen.getByRole("button", { name: /Estudiar/ }));
  expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(before);
  expect(screen.getByRole("button", { name: /Mostrar respuesta/ })).toBeVisible();
});

// iOS Safari shows a snapshot cut off at the status bar while a view
// transition's update callback is pending (issue #16), so lazily loaded tabs
// load first and then morph in a synchronous update.
describe("FlashcardApp morphing into a lazily loaded tab", () => {
  beforeEach(() => {
    // jsdom has no Web Animations; the morph finishes the study panel's fade.
    Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, value: () => [] });
  });
  afterEach(() => {
    Reflect.deleteProperty(document, "startViewTransition");
    Reflect.deleteProperty(Element.prototype, "getAnimations");
  });

  it.each([
    ["Conversa", "main.conversation"],
    ["Escucha", "section.listening"],
  ])("loads %s before the morph and renders it inside a synchronous update", async (tab, panel) => {
    const updates: Array<() => unknown> = [];
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: (update: () => unknown) => {
        updates.push(update);
        return { finished: Promise.resolve(), ready: Promise.resolve(), updateCallbackDone: Promise.resolve() };
      },
    });
    renderApp([card]);
    await waitFor(() => expect(appLoaded()).toBe(true));

    await userEvent.click(screen.getByRole("button", { name: tab }));
    await waitFor(() => expect(updates).toHaveLength(1));

    expect(document.querySelector(panel)).toBeNull();
    let returned: unknown;
    act(() => {
      returned = updates[0]();
    });
    expect(returned).toBeUndefined();
    expect(document.querySelector(panel)).not.toBeNull();
  });
});

// A tab chosen mid-morph replaces the running view transition. WebKit then
// rejects the old one's `ready` without marking it handled (Chrome marks it
// handled, as the spec says), so the iPhone Safari check caught an uncaught
// "AbortError: Old view transition aborted by new view transition.".
describe("FlashcardApp switching tabs during a morph", () => {
  afterEach(() => {
    Reflect.deleteProperty(document, "startViewTransition");
  });

  it("handles the AbortError WebKit gives the morph that the next one replaces", async () => {
    const unhandled: unknown[] = [];
    const recordUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", recordUnhandled);
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: () => ({
        finished: Promise.resolve(),
        ready: Promise.reject(new DOMException("Old view transition aborted by new view transition.", "AbortError")),
        updateCallbackDone: Promise.resolve(),
      }),
    });
    try {
      renderApp([card]);
      await waitFor(() => expect(appLoaded()).toBe(true));

      await userEvent.click(screen.getByRole("button", { name: /Dominadas/ }));
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", recordUnhandled);
    }
  });
});
