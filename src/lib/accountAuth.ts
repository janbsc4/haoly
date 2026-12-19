import {
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPopup,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updatePassword,
  type Auth,
  type User,
} from "firebase/auth";

import type { Locale } from "../types";
import { firebaseAuth } from "./firebaseAuth";

// Email and account management. Loaded only by the sign-in and account
// dialogs, so visitors who never open them don't download it.

export type AuthErrorKey =
  | "wrongCredentials"
  | "weakPassword"
  | "invalidEmail"
  | "tooManyAttempts"
  | "offline"
  | "couldNotCreate"
  | "credentialInUse"
  | "generic";

/** A dialog closed on purpose is not an error worth showing. */
const SILENT_CODES = new Set(["auth/popup-closed-by-user", "auth/cancelled-popup-request"]);

// Wrong password, unknown email and a disabled lookup all map to one message,
// and email-already-in-use to a neutral one, so the forms never reveal
// whether an address already has an account.
const ERROR_KEYS: Record<string, AuthErrorKey> = {
  "auth/invalid-credential": "wrongCredentials",
  "auth/invalid-login-credentials": "wrongCredentials",
  "auth/wrong-password": "wrongCredentials",
  "auth/user-not-found": "wrongCredentials",
  "auth/weak-password": "weakPassword",
  "auth/invalid-email": "invalidEmail",
  "auth/missing-email": "invalidEmail",
  "auth/too-many-requests": "tooManyAttempts",
  "auth/network-request-failed": "offline",
  "auth/email-already-in-use": "couldNotCreate",
  "auth/credential-already-in-use": "credentialInUse",
  "auth/account-exists-with-different-credential": "credentialInUse",
  "auth/provider-already-linked": "credentialInUse",
};

export function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error && typeof error.code === "string"
    ? error.code
    : "";
}

/** The localized message to show for a Firebase error, or null to stay silent. */
export function authErrorKey(error: unknown): AuthErrorKey | null {
  const code = errorCode(error);
  if (SILENT_CODES.has(code)) return null;
  return ERROR_KEYS[code] ?? "generic";
}

export function needsRecentSignIn(error: unknown): boolean {
  return errorCode(error) === "auth/requires-recent-login";
}

function requireAuth(): Auth {
  const auth = firebaseAuth();
  if (!auth) throw new Error("Firebase no está configurado.");
  return auth;
}

function requireUser(): User {
  const user = requireAuth().currentUser;
  if (!user) throw Object.assign(new Error("No hay sesión."), { code: "auth/no-current-user" });
  return user;
}

/** Firebase sends its emails in `auth.languageCode`, so set it before every send. */
function emailSettings(locale: Locale) {
  requireAuth().languageCode = locale;
  return { url: `${window.location.origin}/study/${locale}/` };
}

export async function signUpWithEmail(email: string, password: string, locale: Locale) {
  const { user } = await createUserWithEmailAndPassword(requireAuth(), email, password);
  // The account exists either way; a failed send can be retried with the resend button.
  await sendEmailVerification(user, emailSettings(locale)).catch(() => undefined);
  return user;
}

export async function signInWithEmail(email: string, password: string) {
  return (await signInWithEmailAndPassword(requireAuth(), email, password)).user;
}

/** Resolves for unknown addresses too, so the form can't confirm who has an account. */
export async function sendPasswordReset(email: string, locale: Locale) {
  try {
    await sendPasswordResetEmail(requireAuth(), email, emailSettings(locale));
  } catch (error) {
    if (errorCode(error) !== "auth/user-not-found") throw error;
  }
}

export async function resendVerification(locale: Locale) {
  await sendEmailVerification(requireUser(), emailSettings(locale));
}

/** Picks up a verification completed on another device or tab. */
export async function reloadCurrentUser(): Promise<User | null> {
  const user = requireAuth().currentUser;
  await user?.reload();
  return user;
}

export function hasPassword(user: User): boolean {
  return user.providerData.some((provider) => provider.providerId === EmailAuthProvider.PROVIDER_ID);
}

export function hasGoogle(user: User): boolean {
  return user.providerData.some((provider) => provider.providerId === GoogleAuthProvider.PROVIDER_ID);
}

function googleProvider() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return provider;
}

export async function reauthenticateWithPassword(password: string) {
  const user = requireUser();
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email ?? "", password));
}

export async function reauthenticateWithGoogle() {
  await reauthenticateWithPopup(requireUser(), googleProvider());
}

export async function changePassword(currentPassword: string, newPassword: string) {
  await reauthenticateWithPassword(currentPassword);
  await updatePassword(requireUser(), newPassword);
}

export async function connectGoogle() {
  await linkWithPopup(requireUser(), googleProvider());
}

export async function addPassword(password: string) {
  const user = requireUser();
  await linkWithCredential(user, EmailAuthProvider.credential(user.email ?? "", password));
}

export async function deleteAuthUser(user: User) {
  await deleteUser(user);
}
