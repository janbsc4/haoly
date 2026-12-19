import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { User } from "firebase/auth";

import AccountSettingsDialog from "../src/components/AccountSettingsDialog";
import {
  addPassword,
  changePassword,
  connectGoogle,
  reauthenticateWithGoogle,
  reauthenticateWithPassword,
  reloadCurrentUser,
  resendVerification,
} from "../src/lib/accountAuth";

vi.mock("../src/lib/accountAuth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/lib/accountAuth")>()),
  addPassword: vi.fn(),
  changePassword: vi.fn(),
  connectGoogle: vi.fn(),
  reauthenticateWithGoogle: vi.fn(),
  reauthenticateWithPassword: vi.fn(),
  reloadCurrentUser: vi.fn(),
  resendVerification: vi.fn(),
}));

const firebaseError = (code: string) => Object.assign(new Error(code), { code });

function accountUser(providers: string[], emailVerified = true) {
  return {
    uid: "alice",
    email: "ana@example.com",
    emailVerified,
    providerData: providers.map((providerId) => ({ providerId })),
  } as unknown as User;
}

function renderSettings(
  user: User,
  deleteAccount = vi.fn(async () => "deleted" as const),
) {
  const onClose = vi.fn();
  render(
    <AccountSettingsDialog
      user={user}
      locale="en"
      deleteAccount={deleteAccount}
      onClose={onClose}
      returnFocus={{ current: null }}
    />,
  );
  return { onClose, deleteAccount };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(reloadCurrentUser).mockResolvedValue(null);
  for (const request of [
    addPassword, changePassword, connectGoogle, reauthenticateWithGoogle,
    reauthenticateWithPassword, resendVerification,
  ]) vi.mocked(request).mockResolvedValue(undefined);
});

describe("email status", () => {
  it("looks at the account again when opened, to pick up a verification done elsewhere", () => {
    renderSettings(accountUser(["password"]));
    expect(reloadCurrentUser).toHaveBeenCalled();
  });

  it("offers to resend the link while the email is unverified", async () => {
    renderSettings(accountUser(["password"], false));
    await userEvent.click(screen.getByRole("button", { name: "Resend verification email" }));
    expect(resendVerification).toHaveBeenCalledWith("en");
    expect(await screen.findByText("Verification email sent.")).toBeInTheDocument();
  });

  it("shows a verified email without a resend button", () => {
    renderSettings(accountUser(["password"]));
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Resend/ })).not.toBeInTheDocument();
  });
});

describe("password", () => {
  async function submitNewPassword() {
    await userEvent.type(screen.getByLabelText("Current password"), "old-secret");
    await userEvent.type(screen.getByLabelText("New password"), "new-secret");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
  }

  it("changes the password after asking for the current one", async () => {
    renderSettings(accountUser(["password"]));
    await submitNewPassword();
    expect(changePassword).toHaveBeenCalledWith("old-secret", "new-secret");
    // Beside the form: the dialog scrolls, so a message further down would go unseen.
    const form = screen.getByRole("form", { name: "Change password" });
    expect(await within(form).findByText("Password changed.")).toBeInTheDocument();
  });

  it("explains a rejected password", async () => {
    vi.mocked(changePassword).mockRejectedValue(firebaseError("auth/wrong-password"));
    renderSettings(accountUser(["password"]));
    await submitNewPassword();
    const form = screen.getByRole("form", { name: "Change password" });
    expect(await within(form).findByRole("alert")).toHaveTextContent("The email or password isn't right");
  });

  it("lets a Google-only account add a password", async () => {
    renderSettings(accountUser(["google.com"]));
    expect(screen.queryByLabelText("Current password")).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("New password"), "new-secret");
    await userEvent.click(screen.getByRole("button", { name: "Add password" }));
    expect(addPassword).toHaveBeenCalledWith("new-secret");
    expect(await screen.findByText(/Password added/)).toBeInTheDocument();
  });
});

describe("Google", () => {
  it("connects Google to a password account", async () => {
    renderSettings(accountUser(["password"]));
    await userEvent.click(screen.getByRole("button", { name: /Connect Google/ }));
    expect(connectGoogle).toHaveBeenCalled();
    expect(await screen.findByText("Google connected.")).toBeInTheDocument();
  });

  it("says so when that Google account already belongs to another Haoly account", async () => {
    vi.mocked(connectGoogle).mockRejectedValue(firebaseError("auth/credential-already-in-use"));
    renderSettings(accountUser(["password"]));
    await userEvent.click(screen.getByRole("button", { name: /Connect Google/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already belongs to another Haoly account");
  });

  it("stays quiet when the learner closes the Google window", async () => {
    vi.mocked(connectGoogle).mockRejectedValue(firebaseError("auth/popup-closed-by-user"));
    renderSettings(accountUser(["password"]));
    await userEvent.click(screen.getByRole("button", { name: /Connect Google/ }));
    await waitFor(() => expect(connectGoogle).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("signing in again when Firebase asks for it", () => {
  it("repeats a password change after reauthenticating with the password", async () => {
    vi.mocked(changePassword).mockRejectedValueOnce(firebaseError("auth/requires-recent-login"));
    renderSettings(accountUser(["password"]));
    await userEvent.type(screen.getByLabelText("Current password"), "old-secret");
    await userEvent.type(screen.getByLabelText("New password"), "new-secret");
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));

    await userEvent.type(await screen.findByLabelText("Password"), "old-secret");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));

    expect(reauthenticateWithPassword).toHaveBeenCalledWith("old-secret");
    await waitFor(() => expect(changePassword).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Password changed.")).toBeInTheDocument();
  });

  it("uses Google for a Google-only account", async () => {
    vi.mocked(addPassword).mockRejectedValueOnce(firebaseError("auth/requires-recent-login"));
    renderSettings(accountUser(["google.com"]));
    await userEvent.type(screen.getByLabelText("New password"), "new-secret");
    await userEvent.click(screen.getByRole("button", { name: "Add password" }));

    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: /Sign in with Google/ }));

    expect(reauthenticateWithGoogle).toHaveBeenCalled();
    await waitFor(() => expect(addPassword).toHaveBeenCalledTimes(2));
  });
});

describe("deleting the account", () => {
  async function confirmDeletion() {
    await userEvent.click(screen.getByRole("button", { name: "Delete account…" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, delete my account" }));
  }

  it("asks for confirmation before deleting anything", async () => {
    const { deleteAccount } = renderSettings(accountUser(["password"]));
    await userEvent.click(screen.getByRole("button", { name: "Delete account…" }));
    expect(screen.getByText("This can't be undone", { exact: false })).toBeInTheDocument();
    expect(deleteAccount).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Keep my account" }));
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it("closes the dialog once the account is gone", async () => {
    const { deleteAccount, onClose } = renderSettings(accountUser(["password"]));
    await confirmDeletion();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(deleteAccount).toHaveBeenCalledTimes(1);
  });

  it("signs in again first when the sign-in is too old, then deletes", async () => {
    const deleteAccount = vi.fn()
      .mockResolvedValueOnce("needs-recent-sign-in")
      .mockResolvedValueOnce("deleted");
    const { onClose } = renderSettings(accountUser(["password"]), deleteAccount);
    await confirmDeletion();

    await userEvent.type(await screen.findByLabelText("Password"), "secret123");
    await userEvent.click(screen.getByRole("button", { name: "Confirm" }));

    expect(reauthenticateWithPassword).toHaveBeenCalledWith("secret123");
    await waitFor(() => expect(deleteAccount).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    // The password check happens before the second attempt, never after the data is gone.
    expect(vi.mocked(reauthenticateWithPassword).mock.invocationCallOrder[0])
      .toBeLessThan(deleteAccount.mock.invocationCallOrder[1]);
  });

  it("tells the truth and allows another try when deleting failed", async () => {
    const deleteAccount = vi.fn().mockResolvedValue("failed");
    const { onClose } = renderSettings(accountUser(["password"]), deleteAccount);
    await confirmDeletion();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't delete the account");
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Yes, delete my account" }));
    await waitFor(() => expect(deleteAccount).toHaveBeenCalledTimes(2));
  });

  it("says when only the sign-in is left to remove", async () => {
    renderSettings(accountUser(["password"]), vi.fn().mockResolvedValue("incomplete"));
    await confirmDeletion();
    expect(await screen.findByRole("alert")).toHaveTextContent("We deleted your study data");
  });
});

it("links to the privacy policy", () => {
  renderSettings(accountUser(["password"]));
  expect(screen.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/en/privacy/");
});
