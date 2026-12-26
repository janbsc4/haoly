import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import FlashcardApp from "../src/components/FlashcardApp";
import { resetInstallStateForTests } from "../src/lib/homeScreen";
import { resetRemindersForTests } from "../src/lib/reminders";
import { resetPromptStateForTests } from "../src/lib/studyPrompts";
import type { Flashcard } from "../src/types";

// Accounts are configured; each test starts as a guest or signed in.
const auth = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock("../src/lib/firebaseConfig", async (original) => ({
  ...(await original<object>()),
  isFirebaseConfigured: true,
}));
vi.mock("../src/lib/firebaseLoader", () => ({
  loadFirebaseClient: () => Promise.resolve({
    observeAuth: (onUser: (user: unknown) => void) => {
      onUser(auth.user);
      return () => undefined;
    },
    observeCloudProgress: () => () => undefined,
    observeCloudFavorites: () => () => undefined,
    observeCloudCardPackState: () => () => undefined,
    writeCloudProgressBatch: () => Promise.resolve(),
    writeCloudFavoritesBatch: () => Promise.resolve(),
    observeCloudStudyDays: () => () => undefined,
    writeCloudStudyDaysBatch: () => Promise.resolve(),
    mergeCloudCardPackState: (_uid: string, local: unknown) => Promise.resolve(local),
  }),
}));
vi.mock("../src/lib/firebaseAuth", () => ({ currentFirebaseUser: () => auth.user }));

const signedInLearner = {
  uid: "learner", displayName: "Ana", email: "ana@example.com", providerData: [], isAnonymous: false,
  getIdToken: async () => "token-of-learner",
};
const desktopChrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36";
const REMINDERS_KEY = "yuwenke:reminders:v1";

const cards = Array.from({ length: 14 }, (_, index): Flashcard => ({
  id: `FC${String(index + 1).padStart(3, "0")}`, tipo: "palabra", tema: "saludos", hanzi: `字${index}`, pinyin: "zì",
  espanol: `palabra ${index}`, explicacion: "", ejemplo_hanzi: "", ejemplo_pinyin: "", ejemplo_espanol: "", pagina: "1",
  etiquetas: "", nombres_propios: "", ingles: "", explicacion_ingles: "", ejemplo_ingles: "", etiquetas_ingles: "",
}));

/** Desktop Chrome with push, where the Worker stores every device; `answerTest` is its reply about the test notification. */
function openApp(initialPermission: NotificationPermission = "default", answerTest = () => new Response(null, { status: 503 })) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(desktopChrome);
  Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 0 });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const permission = { value: initialPermission };
  vi.stubGlobal("Notification", Object.assign(function () {}, {
    get permission() { return permission.value; },
    requestPermission: vi.fn(async () => (permission.value = "granted")),
  }));
  vi.stubGlobal("PushManager", function () {});
  const subscription = {
    endpoint: "https://push.test/1",
    toJSON: () => ({ endpoint: "https://push.test/1", keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } }),
    unsubscribe: vi.fn(async () => true),
  };
  let subscribed = false;
  const worker = {
    pushManager: {
      getSubscription: vi.fn(async () => (subscribed ? subscription : null)),
      subscribe: vi.fn(async () => { subscribed = true; return subscription; }),
    },
  };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { register: vi.fn(async () => worker), ready: Promise.resolve(worker), getRegistration: vi.fn(async () => worker) },
  });
  const fetchMock = vi.fn<typeof fetch>(async (url) =>
    typeof url === "string" && url.endsWith("/reminders/test") ? answerTest() : new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  render(
    <FlashcardApp
      cards={cards}
      packs={[{ id: "CP001", title: { es: "Cartas", en: "Cards" }, description: { es: "", en: "" }, mark: "文", theme: "cinnabar" }]}
      packIdByCardId={Object.fromEntries(cards.map((card) => [card.id, "CP001"]))}
    />,
  );
  const puts = () => fetchMock.mock.calls
    .filter(([, init]) => init?.method === "PUT")
    .map(([, init]) => JSON.parse(init?.body as string) as { frequency: string; hour: number });
  return { user: userEvent.setup(), puts };
}

async function mark(user: ReturnType<typeof userEvent.setup>, times: number) {
  for (let index = 0; index < times; index += 1) {
    await user.click(await screen.findByRole("button", { name: /Mostrar respuesta/ }));
    await user.click(screen.getByRole("button", { name: /^La sabía/ }));
  }
}

describe("choosing the reminder time", () => {
  beforeEach(() => {
    window.localStorage.clear();
    resetInstallStateForTests();
    resetPromptStateForTests();
    resetRemindersForTests();
    auth.user = null;
    vi.stubEnv("PUBLIC_REMINDERS_API_URL", "https://worker.test/reminders");
    vi.stubEnv("PUBLIC_REMINDERS_VAPID_KEY", "BNc-vapid-public-key");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetInstallStateForTests();
  });

  it.each([
    ["a guest", null],
    ["a signed-in learner", signedInLearner],
  ])("lets %s open the reminder settings from the question and from its confirmation", async (_who, account) => {
    auth.user = account;
    const { user } = openApp();
    // Signing in reloads the queue; study once it has settled.
    if (account) await waitFor(() => expect(screen.getByRole("button", { name: /cuenta/i })).toHaveTextContent("A"));
    await mark(user, 6);
    expect(await screen.findByText("Un aviso a las 19:00, tú eliges cada cuánto. Sin culpas.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cambiar la hora" }));
    const dialog = await screen.findByRole("dialog", { name: "Recordatorios de estudio" });
    expect(within(dialog).getByRole("combobox", { name: "Hora" })).toHaveValue("19");
    await user.click(within(dialog).getByRole("button", { name: "Entendido" }));

    await user.click(screen.getByRole("button", { name: "Cada día" }));
    expect(await screen.findByText("Listo. Te avisaremos cada día a las 19:00.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cambiar la hora" }));
    expect(await screen.findByRole("dialog", { name: "Recordatorios de estudio" })).toBeInTheDocument();
  });

  it("says a test notification is on its way and which day the first reminder comes", async () => {
    const { user } = openApp("default", () => Response.json({ nextReminderAt: new Date(2026, 11, 24, 19).getTime() }));
    await mark(user, 6);
    await user.click(await screen.findByRole("button", { name: "Cada día" }));
    expect(await screen.findByText(
      /^Listo\. Te avisaremos cada día a las 19:00\. El primero llega el jueves, 24 de diciembre\. Te acabamos de enviar una notificación de prueba/,
    )).toBeInTheDocument();
  });

  it("says so and offers another try when the push service refuses the device, instead of claiming reminders are on", async () => {
    let refused = true;
    const { user } = openApp("default", () => refused
      ? Response.json({ error: { code: "push-refused" } }, { status: 502 })
      : Response.json({ nextReminderAt: Date.now() }));
    await mark(user, 6);
    await user.click(await screen.findByRole("button", { name: "Cambiar la hora" }));
    const dialog = await screen.findByRole("dialog", { name: "Recordatorios de estudio" });
    await user.click(within(dialog).getByRole("button", { name: "Cada día" }));
    expect(await within(dialog).findByText(/ha rechazado la prueba, así que los recordatorios están apagados/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Apagados" })).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem(REMINDERS_KEY)).toBeNull();

    refused = false;
    await user.click(within(dialog).getByRole("button", { name: "Cada día" }));
    expect(await within(dialog).findByText(/^Listo\. Te avisaremos cada día/)).toBeInTheDocument();
  });

  it("sends one request when the learner saves a new time, never one per step of the picker", async () => {
    window.localStorage.setItem(REMINDERS_KEY, JSON.stringify({
      frequency: "daily", hour: 19, endpoint: "https://push.test/1", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, locale: "es",
      account: "guest", confirmedAt: Date.now(), pendingDeletions: [],
    }));
    const { user, puts } = openApp("granted");
    await user.click(await screen.findByRole("button", { name: /cuenta/i }));
    await user.click(await screen.findByRole("menuitem", { name: "Recordatorios de estudio" }));
    const dialog = await screen.findByRole("dialog", { name: "Recordatorios de estudio" });
    const time = within(dialog).getByRole("combobox", { name: "Hora" });
    const save = within(dialog).getByRole("button", { name: "Guardar hora" });
    expect(save).toBeDisabled();

    await user.selectOptions(time, "06:00");
    await user.selectOptions(time, "07:00");
    await user.selectOptions(time, "08:00");
    expect(puts()).toEqual([]);
    await user.click(save);

    expect(await within(dialog).findByText("Listo. Te avisaremos cada día a las 08:00.")).toBeInTheDocument();
    expect(puts()).toEqual([expect.objectContaining({ frequency: "daily", hour: 8 })]);
    expect(JSON.parse(window.localStorage.getItem(REMINDERS_KEY)!)).toMatchObject({ frequency: "daily", hour: 8 });
    expect(save).toBeDisabled();
  });

  it("turns reminders on at the time picked before choosing how often", async () => {
    const { user, puts } = openApp();
    await mark(user, 6);
    await user.click(await screen.findByRole("button", { name: "Cambiar la hora" }));
    const dialog = await screen.findByRole("dialog", { name: "Recordatorios de estudio" });
    // Off: nothing to save yet, the time goes with the frequency.
    expect(within(dialog).queryByRole("button", { name: "Guardar hora" })).toBeNull();
    await user.selectOptions(within(dialog).getByRole("combobox", { name: "Hora" }), "08:00");
    await user.click(within(dialog).getByRole("button", { name: "Cada semana" }));

    expect(await within(dialog).findByText("Listo. Te avisaremos cada semana a las 08:00.")).toBeInTheDocument();
    expect(puts()).toEqual([expect.objectContaining({ frequency: "weekly", hour: 8 })]);
    // Choosing in the dialog answers the study-screen question.
    await user.click(within(dialog).getByRole("button", { name: "Entendido" }));
    await waitFor(() => expect(screen.queryByText("¿Quieres un recordatorio para estudiar?")).toBeNull());
  });
});
