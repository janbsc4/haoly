import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import FlashcardApp from "../src/components/FlashcardApp";
import {
  HOME_SCREEN_HINT_DISMISSED_KEY,
  refreshInstallStateForTests,
  resetInstallStateForTests,
} from "../src/lib/homeScreen";
import { resetRemindersForTests } from "../src/lib/reminders";
import { STUDY_PROMPTS_KEY, resetPromptStateForTests } from "../src/lib/studyPrompts";
import type { Flashcard } from "../src/types";

const iPhoneSafari = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1";
const desktopChrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36";

const baseCard: Flashcard = {
  id: "FC001", tipo: "palabra", tema: "saludos", hanzi: "你好", pinyin: "nǐ hǎo", espanol: "hola",
  explicacion: "Un saludo básico.", ejemplo_hanzi: "你好！", ejemplo_pinyin: "Nǐ hǎo!", ejemplo_espanol: "¡Hola!",
  pagina: "1", etiquetas: "saludo", nombres_propios: "", ingles: "", explicacion_ingles: "", ejemplo_ingles: "", etiquetas_ingles: "",
};
const cards = Array.from({ length: 14 }, (_, index): Flashcard => ({
  ...baseCard,
  id: `FC${String(index + 1).padStart(3, "0")}`,
  hanzi: `字${index}`,
  espanol: `palabra ${index}`,
}));

function renderApp() {
  return render(
    <FlashcardApp
      cards={cards}
      packs={[{ id: "CP001", title: { es: "Cartas", en: "Cards" }, description: { es: "Para practicar.", en: "For practice." }, mark: "文", theme: "cinnabar" }]}
      packIdByCardId={Object.fromEntries(cards.map((item) => [item.id, "CP001"]))}
    />,
  );
}

function setBrowser({ userAgent, touch, push }: { userAgent: string; touch: boolean; push: boolean }) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(userAgent);
  Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: touch ? 5 : 0 });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)" ? touch : false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
  if (push) {
    const requestPermission = vi.fn(async () => "granted");
    vi.stubGlobal("Notification", Object.assign(function () {}, { permission: "default", requestPermission }));
    vi.stubGlobal("PushManager", function () {});
    const worker = {
      pushManager: {
        getSubscription: vi.fn(async () => null),
        subscribe: vi.fn(async () => ({
          endpoint: "https://push.test/1",
          toJSON: () => ({ endpoint: "https://push.test/1", keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } }),
          unsubscribe: vi.fn(async () => true),
        })),
      },
    };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { register: vi.fn(async () => worker), ready: Promise.resolve(worker), getRegistration: vi.fn(async () => worker) },
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    return { requestPermission };
  }
  return { requestPermission: vi.fn() };
}

async function mark(user: ReturnType<typeof userEvent.setup>, times = 1) {
  for (let index = 0; index < times; index += 1) {
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    await user.click(screen.getByRole("button", { name: /^La sabía/ }));
  }
}

const installBanner = () => screen.queryByText("Ten Haoly en tu pantalla de inicio");
const remindersBanner = () => screen.queryByText("¿Quieres un recordatorio para estudiar?");

describe("study prompts in the study screen", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetInstallStateForTests();
    resetPromptStateForTests();
    resetRemindersForTests();
    vi.stubEnv("PUBLIC_REMINDERS_API_URL", "https://worker.test/reminders");
    vi.stubEnv("PUBLIC_REMINDERS_VAPID_KEY", "BNc-vapid-public-key");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetInstallStateForTests();
  });

  it("shows nothing until the third card is marked, and skipping does not count", async () => {
    setBrowser({ userAgent: iPhoneSafari, touch: true, push: false });
    refreshInstallStateForTests();
    const user = userEvent.setup();
    renderApp();
    await mark(user, 2);
    for (let skipped = 0; skipped < 2; skipped += 1) {
      await user.click(await screen.findByRole("button", { name: "Más opciones" }));
      await user.click(screen.getByRole("menuitem", { name: /Saltar/ }));
    }
    expect(installBanner()).toBeNull();
    await mark(user);
    expect(await screen.findByText("Ten Haoly en tu pantalla de inicio")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(STUDY_PROMPTS_KEY)!)).toMatchObject({ marks: 3, installShown: true });
  });

  it("announces the invitation politely without taking focus, above the card", async () => {
    setBrowser({ userAgent: iPhoneSafari, touch: true, push: false });
    refreshInstallStateForTests();
    const user = userEvent.setup();
    renderApp();
    await mark(user, 3);
    const banner = await screen.findByText("Ten Haoly en tu pantalla de inicio");
    const region = banner.closest("[role=status]")!;
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region.contains(document.activeElement)).toBe(false);
    const panel = region.closest(".session-panel")!;
    expect(panel.firstElementChild).toBe(region);
  });

  it("does not trigger card shortcuts from within the banner", async () => {
    setBrowser({ userAgent: iPhoneSafari, touch: true, push: false });
    refreshInstallStateForTests();
    const user = userEvent.setup();
    renderApp();
    await mark(user, 3);
    const button = await screen.findByRole("button", { name: "Ver cómo" });
    button.focus();
    await user.keyboard("3");
    expect(screen.getByText("Ten Haoly en tu pantalla de inicio")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem(STUDY_PROMPTS_KEY)!).marks).toBe(3);
  });

  it("goes straight to the numbered iPhone steps", async () => {
    setBrowser({ userAgent: iPhoneSafari, touch: true, push: false });
    refreshInstallStateForTests();
    const user = userEvent.setup();
    renderApp();
    await mark(user, 3);
    await user.click(await screen.findByRole("button", { name: "Ver cómo" }));
    const steps = await screen.findAllByRole("listitem");
    expect(window.localStorage.getItem(HOME_SCREEN_HINT_DISMISSED_KEY)).toBe("1");
    expect(steps.map((step) => step.textContent)).toEqual([
      expect.stringContaining("botón de líneas"),
      expect.stringContaining("Compartir"),
      expect.stringContaining("Añadir a pantalla de inicio"),
      expect.stringContaining("Añadir"),
    ]);
    expect(screen.getByText(/En iOS 26, el primer botón es «…»/)).toBeInTheDocument();
  });

  it("keeps the install entry in the account menu after the invitation was closed", async () => {
    setBrowser({ userAgent: iPhoneSafari, touch: true, push: false });
    refreshInstallStateForTests();
    const user = userEvent.setup();
    renderApp();
    await mark(user, 3);
    await user.click(await screen.findByRole("button", { name: "Cerrar sugerencia de instalación" }));
    expect(installBanner()).toBeNull();
    await user.click(screen.getByRole("button", { name: /cuenta/i }));
    expect(await screen.findByRole("menuitem", { name: "Instalar Haoly" })).toBeInTheDocument();
  });

  it("keeps card shortcuts off while a dialog from the menu covers the card", async () => {
    setBrowser({ userAgent: iPhoneSafari, touch: true, push: false });
    refreshInstallStateForTests();
    const user = userEvent.setup();
    renderApp();
    const reveal = await screen.findByRole("button", { name: /Mostrar respuesta/ });
    await user.click(screen.getByRole("button", { name: /cuenta/i }));
    await user.click(await screen.findByRole("menuitem", { name: "Instalar Haoly" }));
    await screen.findByRole("dialog");
    // Focus falls back to the page when the dialog's focused button is disabled.
    (document.activeElement as HTMLElement).blur();
    await user.keyboard(" 3");
    expect(reveal).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { hidden: true })).toHaveAttribute("aria-valuenow", "1");
  });

  it("offers installing from the menu on computers but never invites automatically", async () => {
    setBrowser({ userAgent: desktopChrome, touch: false, push: false });
    window.dispatchEvent(Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: vi.fn(), userChoice: new Promise(() => {}) }));
    const user = userEvent.setup();
    renderApp();
    await mark(user, 4);
    expect(installBanner()).toBeNull();
    await user.click(screen.getByRole("button", { name: /cuenta/i }));
    expect(await screen.findByRole("menuitem", { name: "Instalar Haoly" })).toBeInTheDocument();
  });

  it("asks about reminders at the sixth mark without asking the browser for permission", async () => {
    const { requestPermission } = setBrowser({ userAgent: desktopChrome, touch: false, push: true });
    const user = userEvent.setup();
    renderApp();
    await mark(user, 5);
    expect(remindersBanner()).toBeNull();
    await mark(user);
    expect(await screen.findByText("¿Quieres un recordatorio para estudiar?")).toBeInTheDocument();
    expect(requestPermission).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cada día" }));
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Te avisaremos cada día a las 19:00/)).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("yuwenke:reminders:v1")!)).toMatchObject({ frequency: "daily" });
  });

  it("treats \"Ahora no\" as not now and never asks again", async () => {
    const { requestPermission } = setBrowser({ userAgent: desktopChrome, touch: false, push: true });
    const user = userEvent.setup();
    renderApp();
    await mark(user, 6);
    await user.click(await screen.findByRole("button", { name: "Ahora no" }));
    await mark(user, 4);
    expect(remindersBanner()).toBeNull();
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("hides reminders entirely when the feature is not configured", async () => {
    setBrowser({ userAgent: desktopChrome, touch: false, push: true });
    vi.stubEnv("PUBLIC_REMINDERS_VAPID_KEY", "");
    const user = userEvent.setup();
    renderApp();
    await mark(user, 7);
    expect(remindersBanner()).toBeNull();
    await user.click(screen.getByRole("button", { name: /cuenta/i }));
    expect(screen.queryByRole("menuitem", { name: "Recordatorios de estudio" })).toBeNull();
  });

  it("never shows both prompts back to back", async () => {
    setBrowser({ userAgent: iPhoneSafari, touch: true, push: true });
    refreshInstallStateForTests();
    const user = userEvent.setup();
    renderApp();
    await mark(user, 3);
    await screen.findByText("Ten Haoly en tu pantalla de inicio");
    await mark(user, 3);
    expect(remindersBanner()).toBeNull(); // sixth mark, but the install invitation is still open
    await user.click(screen.getByRole("button", { name: "Cerrar sugerencia de instalación" }));
    await mark(user, 2);
    expect(remindersBanner()).toBeNull();
    await mark(user);
    expect(await screen.findByText("¿Quieres un recordatorio para estudiar?")).toBeInTheDocument();
    expect(installBanner()).toBeNull();
  });

  it("lets the account menu switch reminders off", async () => {
    setBrowser({ userAgent: desktopChrome, touch: false, push: true });
    vi.stubGlobal("Notification", Object.assign(function () {}, { permission: "granted" }));
    window.localStorage.setItem("yuwenke:reminders:v1", JSON.stringify({
      frequency: "weekly", endpoint: "https://push.test/1", timeZone: "UTC", locale: "es", account: "guest", confirmedAt: Date.now(), pendingDeletions: [],
    }));
    const user = userEvent.setup();
    renderApp();
    await user.click(await screen.findByRole("button", { name: /cuenta/i }));
    await user.click(await screen.findByRole("menuitem", { name: "Recordatorios de estudio" }));
    const weekly = await screen.findByRole("button", { name: "Cada semana" });
    expect(weekly).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Apagados" }));
    await waitFor(() => expect(screen.getByText(/Recordatorios apagados/)).toBeInTheDocument());
    expect(window.localStorage.getItem("yuwenke:reminders:v1")).toBeNull();
  });
});
