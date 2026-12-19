import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
} from "firebase/auth";

import {
  authErrorKey,
  sendPasswordReset,
  signUpWithEmail,
} from "../src/lib/accountAuth";

const fakeAuth = vi.hoisted(() => ({ languageCode: null as string | null, currentUser: null }));

vi.mock("firebase/auth", () => ({
  createUserWithEmailAndPassword: vi.fn(),
  sendEmailVerification: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  deleteUser: vi.fn(),
  EmailAuthProvider: { PROVIDER_ID: "password" },
  GoogleAuthProvider: Object.assign(vi.fn(), { PROVIDER_ID: "google.com" }),
}));
vi.mock("../src/lib/firebaseAuth", () => ({ firebaseAuth: () => fakeAuth }));

const firebaseError = (code: string) => Object.assign(new Error(code), { code });

beforeEach(() => {
  vi.mocked(sendEmailVerification).mockResolvedValue(undefined);
  vi.mocked(sendPasswordResetEmail).mockResolvedValue(undefined);
});

describe("mapping Firebase errors to learner-facing messages", () => {
  it.each([
    ["auth/invalid-credential", "wrongCredentials"],
    ["auth/wrong-password", "wrongCredentials"],
    ["auth/user-not-found", "wrongCredentials"],
    ["auth/weak-password", "weakPassword"],
    ["auth/invalid-email", "invalidEmail"],
    ["auth/too-many-requests", "tooManyAttempts"],
    ["auth/network-request-failed", "offline"],
    ["auth/email-already-in-use", "couldNotCreate"],
    ["auth/credential-already-in-use", "credentialInUse"],
    ["auth/internal-error", "generic"],
  ])("maps %s to %s", (code, key) => {
    expect(authErrorKey(firebaseError(code))).toBe(key);
  });

  it("stays silent when the learner closes the Google window", () => {
    expect(authErrorKey(firebaseError("auth/popup-closed-by-user"))).toBeNull();
  });
});

describe("emails are sent in the learner's language", () => {
  it("sets the language, verifies a new account and returns to the study page", async () => {
    const user = { uid: "u" };
    vi.mocked(createUserWithEmailAndPassword).mockResolvedValue({ user } as never);

    await signUpWithEmail("a@example.com", "secret1", "es");

    expect(fakeAuth.languageCode).toBe("es");
    expect(sendEmailVerification).toHaveBeenCalledWith(user, {
      url: `${window.location.origin}/study/es/`,
    });
  });

  it("still creates the account when the verification email could not be sent", async () => {
    vi.mocked(createUserWithEmailAndPassword).mockResolvedValue({ user: { uid: "u" } } as never);
    vi.mocked(sendEmailVerification).mockRejectedValue(firebaseError("auth/too-many-requests"));

    await expect(signUpWithEmail("a@example.com", "secret1", "en")).resolves.toEqual({ uid: "u" });
  });
});

describe("resetting a password", () => {
  it("looks the same for an unknown address as for a known one", async () => {
    vi.mocked(sendPasswordResetEmail).mockRejectedValue(firebaseError("auth/user-not-found"));
    await expect(sendPasswordReset("nobody@example.com", "en")).resolves.toBeUndefined();
  });

  it("still reports problems that say nothing about accounts, such as no connection", async () => {
    vi.mocked(sendPasswordResetEmail).mockRejectedValue(firebaseError("auth/network-request-failed"));
    await expect(sendPasswordReset("a@example.com", "en")).rejects.toMatchObject({
      code: "auth/network-request-failed",
    });
  });
});
