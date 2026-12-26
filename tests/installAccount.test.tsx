import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import FlashcardApp from "../src/components/FlashcardApp";
import { refreshInstallStateForTests, resetInstallStateForTests } from "../src/lib/homeScreen";
import { STUDY_PROMPTS_KEY, resetPromptStateForTests } from "../src/lib/studyPrompts";
import { localProgress } from "../src/lib/localProgress";
import type { Flashcard, ProgressMap } from "../src/types";

const auth = vi.hoisted(() => ({ report: undefined as ((user: unknown) => void) | undefined }));

vi.mock("../src/lib/firebaseConfig", async (original) => ({
  ...(await original<object>()),
  isFirebaseConfigured: true,
}));
vi.mock("../src/lib/firebaseLoader", () => ({
  loadFirebaseClient: () => Promise.resolve({
    observeAuth: (onUser: (user: unknown) => void) => {
      auth.report = onUser;
      onUser(null);
      return () => undefined;
    },
    observeCloudProgress: () => () => undefined,
    observeCloudFavorites: () => () => undefined,
    observeCloudCardPackState: () => () => undefined,
    writeCloudProgressBatch: () => Promise.resolve(),
    writeCloudFavoritesBatch: () => Promise.resolve(),
    observeCloudStudyDays: () => () => undefined,
    writeCloudStudyDaysBatch: () => Promise.resolve(),
    mergeCloudCardPackState: () => new Promise(() => undefined),
  }),
}));

const iPhoneSafari = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1";
const androidChrome = "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36";

const cards = Array.from({ length: 24 }, (_, index): Flashcard => ({
  id: `FC${String(index + 1).padStart(3, "0")}`, tipo: "palabra", tema: "saludos", hanzi: `字${index}`, pinyin: "zì", espanol: `palabra ${index}`,
  explicacion: "", ejemplo_hanzi: "", ejemplo_pinyin: "", ejemplo_espanol: "", pagina: "1", etiquetas: "",
  nombres_propios: "", ingles: "", explicacion_ingles: "", ejemplo_ingles: "", etiquetas_ingles: "",
}));

function openApp({ userAgent = iPhoneSafari, standalone, appleStandalone = standalone }: {
  userAgent?: string; standalone: boolean; appleStandalone?: boolean;
}) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  Object.defineProperty(navigator, "standalone", { configurable: true, value: appleStandalone });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)" || (standalone && query === "(display-mode: standalone)"),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  refreshInstallStateForTests();
  render(
    <FlashcardApp
      cards={cards}
      packs={[{ id: "CP001", title: { es: "Cartas", en: "Cards" }, description: { es: "", en: "" }, mark: "文", theme: "cinnabar" }]}
      packIdByCardId={Object.fromEntries(cards.map((card) => [card.id, "CP001"]))}
    />,
  );
  return userEvent.setup();
}

const accountBanner = "Inicia sesión para guardar tu progreso";

describe("bringing progress into the installed iPhone app", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetInstallStateForTests();
    resetPromptStateForTests();
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, "standalone");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetInstallStateForTests();
  });

  it("invites a signed-out learner to sign in on the first card of the installed app", async () => {
    const user = openApp({ standalone: true });
    expect(await screen.findByText(accountBanner)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Iniciar sesión" }));
    expect(await screen.findByRole("dialog")).toHaveClass("login-dialog");
  });

  it("does not ask again after \"Ahora no\"", async () => {
    const user = openApp({ standalone: true });
    await user.click(await screen.findByRole("button", { name: "Ahora no" }));
    expect(screen.queryByText(accountBanner)).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(STUDY_PROMPTS_KEY)!)).toMatchObject({ accountClosedAt: 0 });
  });

  it("withdraws the invitation as soon as the learner signs in", async () => {
    openApp({ standalone: true });
    await screen.findByText(accountBanner);
    act(() => auth.report?.({ uid: "learner", displayName: "Ana", email: "ana@example.com", providerData: [] }));
    await waitFor(() => expect(screen.queryByText(accountBanner)).toBeNull());
  });

  it.each([
    ["the iPhone browser", { standalone: false }],
    ["an installed Android app, which shares the browser's progress", { userAgent: androidChrome, standalone: true }],
  ])("does not ask in %s", async (_name, environment) => {
    openApp({ ...environment, appleStandalone: false });
    await screen.findByRole("button", { name: /Mostrar respuesta/ });
    expect(screen.queryByText(accountBanner)).toBeNull();
  });

  it("notes beside the install steps how to keep progress, and returns to them after the sign-in dialog", async () => {
    const user = openApp({ standalone: false });
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    await user.click(screen.getByRole("button", { name: /^La sabía/ }));
    await user.click(screen.getByRole("button", { name: /cuenta/i }));
    await user.click(await screen.findByRole("menuitem", { name: "Instalar Haoly" }));
    expect(await screen.findAllByRole("listitem")).toHaveLength(4);
    await user.click(screen.getByRole("button", { name: "Iniciar sesión aquí" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveClass("login-dialog"));
    await user.keyboard("{Escape}");
    expect(await screen.findAllByRole("listitem")).toHaveLength(4);
  });

  function studiedCards(count: number) {
    const entries = cards.slice(0, count).map((card) => [`${card.id}::hanzi-es`, {
      cardId: card.id, direction: "hanzi-es", status: "learning", clientUpdatedAt: 1, serverUpdatedAt: null, schemaVersion: 1,
    }]);
    localProgress.writeGuest(Object.fromEntries(entries) as ProgressMap);
  }

  it("warns a guest with 20 studied cards before the steps, and lets them continue", async () => {
    studiedCards(20);
    const user = openApp({ standalone: false });
    await user.click(await screen.findByRole("button", { name: /cuenta/i }));
    await user.click(await screen.findByRole("menuitem", { name: "Instalar Haoly" }));
    expect(await screen.findByText(/Has estudiado 20 cartas aquí/)).toBeInTheDocument();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Continuar sin iniciar sesión" }));
    expect(await screen.findAllByRole("listitem")).toHaveLength(4);
  });

  it("shows the steps, with the note, to a guest with 19 studied cards", async () => {
    studiedCards(19);
    const user = openApp({ standalone: false });
    await user.click(await screen.findByRole("button", { name: /cuenta/i }));
    await user.click(await screen.findByRole("menuitem", { name: "Instalar Haoly" }));
    expect(await screen.findAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByRole("button", { name: "Iniciar sesión aquí" })).toBeInTheDocument();
  });

  it("leaves the note out when there is no progress to keep", async () => {
    const user = openApp({ standalone: false });
    await user.click(await screen.findByRole("button", { name: /cuenta/i }));
    await user.click(await screen.findByRole("menuitem", { name: "Instalar Haoly" }));
    expect(await screen.findAllByRole("listitem")).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Iniciar sesión aquí" })).toBeNull();
  });
});
