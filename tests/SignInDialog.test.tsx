import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import SignInDialog from "../src/components/SignInDialog";
import {
  resendVerification,
  sendPasswordReset,
  signInWithEmail,
  signUpWithEmail,
} from "../src/lib/accountAuth";
import { guestDiscardedAt } from "../src/lib/guestStudy";
import { localProgress } from "../src/lib/localProgress";

vi.mock("../src/lib/accountAuth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/accountAuth")>()),
  signUpWithEmail: vi.fn(),
  signInWithEmail: vi.fn(),
  sendPasswordReset: vi.fn(),
  resendVerification: vi.fn(),
}));

/** Someone who has studied a card here before signing in. */
function studyAsGuest() {
  localProgress.writeGuest({
    "FC001::hanzi-meaning": {
      cardId: "FC001", direction: "hanzi-meaning", status: "known", clientUpdatedAt: 10, serverUpdatedAt: null,
      resetAt: 0, schemaVersion: 2,
    },
  });
}

const firebaseError = (code: string) => Object.assign(new Error(code), { code });

function renderDialog(overrides: Partial<React.ComponentProps<typeof SignInDialog>> = {}) {
  const props = {
    locale: "en" as const,
    firebaseConfigured: true,
    firebaseReady: true,
    onGoogle: vi.fn(),
    onClose: vi.fn(),
    returnFocus: { current: null },
    ...overrides,
  };
  render(<SignInDialog {...props} />);
  return props;
}

const email = () => screen.getByLabelText("Email");
const password = () => screen.getByLabelText(/password/i);

async function fillAndSubmit(button: string, address = "ana@example.com", secret = "secret123") {
  await userEvent.type(email(), address);
  await userEvent.type(password(), secret);
  await userEvent.click(screen.getByRole("button", { name: button }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(signUpWithEmail).mockResolvedValue({} as never);
  vi.mocked(signInWithEmail).mockResolvedValue({} as never);
  vi.mocked(sendPasswordReset).mockResolvedValue(undefined);
  vi.mocked(resendVerification).mockResolvedValue(undefined);
});

it("offers Google first and the email form after it", () => {
  renderDialog();
  const buttons = screen.getAllByRole("button").map((button) => button.textContent);
  expect(buttons[0]).toContain("Continue with Google");
  expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
});

it("shows only the offline note when Firebase isn't configured", () => {
  renderDialog({ firebaseConfigured: false });
  expect(screen.getByText(/Sync isn't configured/)).toBeInTheDocument();
  expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
});

describe("what happens to the progress on this device", () => {
  const choices = () => screen.queryAllByRole("radio").map((radio) => (radio as HTMLInputElement).checked);

  it("is explained before anything else, and combined unless the learner chooses otherwise", async () => {
    studyAsGuest();
    const { onGoogle } = renderDialog();
    const google = screen.getByRole("button", { name: /Continue with Google/ });
    const [combine] = screen.getAllByRole("radio");
    expect(screen.getByText(/on this device will be saved to your account/)).toBeInTheDocument();
    expect(combine.compareDocumentPosition(google)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(choices()).toEqual([true, false]);
    await userEvent.click(google);
    expect(onGoogle).toHaveBeenCalledWith("join");
  });

  it("is discarded with Google or an email only when chosen", async () => {
    studyAsGuest();
    let discardedDuringSignIn: number | null = null;
    vi.mocked(signInWithEmail).mockImplementation(async () => {
      discardedDuringSignIn = guestDiscardedAt();
      return {} as never;
    });
    const { onGoogle } = renderDialog();
    const discard = screen.getByRole("radio", { name: /Keep only the account's/ });
    expect(discard).toHaveAccessibleDescription(/on this device are deleted/);
    await userEvent.click(discard);
    await userEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
    expect(onGoogle).toHaveBeenCalledWith("discard");
    await fillAndSubmit("Sign in");
    expect(discardedDuringSignIn).not.toBeNull();
  });

  it("always goes to a new account", async () => {
    studyAsGuest();
    renderDialog();
    await userEvent.click(screen.getByRole("radio", { name: /Keep only the account's/ }));
    await userEvent.click(screen.getByRole("button", { name: "Create an account" }));
    expect(choices()).toEqual([]);
    expect(screen.getByText(/on this device will be saved to your account/)).toBeInTheDocument();
    await fillAndSubmit("Create account");
    expect(signUpWithEmail).toHaveBeenCalled();
    expect(guestDiscardedAt()).toBeNull();
  });

  it("asks nothing when there is none", () => {
    renderDialog();
    expect(choices()).toEqual([]);
    expect(screen.getByText(/in your account will appear on this device/)).toBeInTheDocument();
  });
});

describe("signing in with email", () => {
  it("signs in and closes the dialog", async () => {
    const { onClose } = renderDialog();
    await fillAndSubmit("Sign in");
    expect(signInWithEmail).toHaveBeenCalledWith("ana@example.com", "secret123");
    expect(onClose).toHaveBeenCalled();
  });

  it("uses the browser's password manager hints", () => {
    renderDialog();
    expect(email()).toHaveAttribute("autocomplete", "email");
    expect(password()).toHaveAttribute("autocomplete", "current-password");
  });

  it("disables the form while the request is pending", async () => {
    let finish: () => void = () => undefined;
    vi.mocked(signInWithEmail).mockImplementation(() => new Promise((resolve) => {
      finish = () => resolve({} as never);
    }));
    renderDialog();
    await fillAndSubmit("Sign in");
    expect(email()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Signing in…" })).toBeDisabled();
    finish();
    await waitFor(() => expect(email()).toBeEnabled());
  });

  it.each([
    ["auth/invalid-credential", "The email or password isn't right"],
    ["auth/wrong-password", "The email or password isn't right"],
    ["auth/user-not-found", "The email or password isn't right"],
    ["auth/invalid-email", "doesn't look like an email"],
    ["auth/too-many-requests", "Too many attempts"],
    ["auth/network-request-failed", "No connection"],
    ["auth/internal-error", "Something went wrong"],
  ])("explains %s in plain words, linked to the fields", async (code, text) => {
    vi.mocked(signInWithEmail).mockRejectedValue(firebaseError(code));
    renderDialog();
    await fillAndSubmit("Sign in");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(text);
    expect(email()).toHaveAttribute("aria-describedby", alert.id);
    expect(password()).toHaveAttribute("aria-describedby", alert.id);
  });

  it("says the same thing for an unknown email as for a wrong password", async () => {
    vi.mocked(signInWithEmail).mockRejectedValue(firebaseError("auth/user-not-found"));
    renderDialog();
    await fillAndSubmit("Sign in");
    const unknown = (await screen.findByRole("alert")).textContent;
    expect(unknown).not.toMatch(/no account|not found|doesn't exist/i);
  });
});

describe("creating an account", () => {
  async function openCreate() {
    await userEvent.click(screen.getByRole("button", { name: "Create an account" }));
  }

  it("creates the account in the page's language and confirms the verification email", async () => {
    renderDialog({ locale: "es" });
    await userEvent.click(screen.getByRole("button", { name: "Crear una cuenta" }));
    await userEvent.type(screen.getByLabelText("Correo electrónico"), "ana@example.com");
    await userEvent.type(screen.getByLabelText(/Crea una contraseña/), "secret123");
    await userEvent.click(screen.getByRole("button", { name: "Crear cuenta" }));

    expect(signUpWithEmail).toHaveBeenCalledWith("ana@example.com", "secret123", "es");
    expect(await screen.findByText("Tu cuenta está lista")).toBeInTheDocument();
    expect(screen.getByText(/ana@example.com/)).toBeInTheDocument();
  });

  it("asks for a new password and links to the privacy policy", async () => {
    renderDialog();
    await openCreate();
    expect(password()).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByRole("link", { name: "privacy policy" })).toHaveAttribute("href", "/en/privacy/");
  });

  it("resends the verification email on request", async () => {
    renderDialog();
    await openCreate();
    await fillAndSubmit("Create account");
    await userEvent.click(await screen.findByRole("button", { name: "Resend verification email" }));
    expect(resendVerification).toHaveBeenCalledWith("en");
    expect(await screen.findByRole("status")).toHaveTextContent("Verification email sent.");
  });

  it("tells the learner to wait when resending is rate limited", async () => {
    vi.mocked(resendVerification).mockRejectedValue(firebaseError("auth/too-many-requests"));
    renderDialog();
    await openCreate();
    await fillAndSubmit("Create account");
    await userEvent.click(await screen.findByRole("button", { name: "Resend verification email" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many attempts");
  });

  it("explains a weak password", async () => {
    vi.mocked(signUpWithEmail).mockRejectedValue(firebaseError("auth/weak-password"));
    renderDialog();
    await openCreate();
    await fillAndSubmit("Create account", "ana@example.com", "123456");
    expect(await screen.findByRole("alert")).toHaveTextContent("longer password");
  });

  it("never confirms that an address already has an account", async () => {
    vi.mocked(signUpWithEmail).mockRejectedValue(firebaseError("auth/email-already-in-use"));
    renderDialog();
    await openCreate();
    await fillAndSubmit("Create account");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We couldn't create the account with those details.");
    expect(alert.textContent).not.toMatch(/already (in use|registered|exists)/i);
  });
});

describe("resetting a password", () => {
  async function openReset() {
    await userEvent.click(screen.getByRole("button", { name: "Forgot your password?" }));
  }

  it("moves focus to the email field and hides the password field", async () => {
    renderDialog();
    await openReset();
    expect(email()).toHaveFocus();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  });

  it("answers the same way whether or not the address has an account", async () => {
    renderDialog();
    await openReset();
    await userEvent.type(email(), "nobody@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(sendPasswordReset).toHaveBeenCalledWith("nobody@example.com", "en");
    expect(await screen.findByRole("status")).toHaveTextContent(
      "If there's an account for that address, we've sent a link to reset the password.",
    );
  });

  it("returns to signing in", async () => {
    renderDialog();
    await openReset();
    await userEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });
});

it("starts the Google sign-in from its button", async () => {
  const { onGoogle } = renderDialog();
  await userEvent.click(screen.getByRole("button", { name: /Continue with Google/ }));
  expect(onGoogle).toHaveBeenCalled();
});
