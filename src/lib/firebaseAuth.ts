import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
  type Unsubscribe,
} from "firebase/auth";

import { firebaseConfig, isFirebaseConfigured } from "./firebaseConfig";

let cachedAuth: Auth | null = null;

/** The shared Firebase app, or null when this build has no Firebase configuration. */
export function firebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured || typeof window === "undefined") return null;
  return getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
}

/**
 * True only for `npm run dev` with PUBLIC_FIREBASE_EMULATORS=true. Both
 * operands are build-time constants, so production builds drop the emulator
 * wiring entirely.
 */
export const firebaseEmulatorsEnabled =
  import.meta.env.DEV && import.meta.env.PUBLIC_FIREBASE_EMULATORS === "true";

export function firebaseAuth(): Auth | null {
  if (cachedAuth) return cachedAuth;
  const app = firebaseApp();
  if (!app) return null;
  cachedAuth = getAuth(app);
  if (firebaseEmulatorsEnabled) {
    connectAuthEmulator(cachedAuth, "http://127.0.0.1:9099", { disableWarnings: true });
  }
  void setPersistence(cachedAuth, browserLocalPersistence).catch(() => undefined);
  return cachedAuth;
}

export function currentFirebaseUser(): User | null {
  return firebaseAuth()?.currentUser ?? null;
}

export function observeAuth(
  onUser: (user: User | null) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  const auth = firebaseAuth();
  if (!auth) return () => undefined;
  return onAuthStateChanged(auth, onUser, onError);
}

export async function signInWithGoogle(): Promise<User> {
  const auth = firebaseAuth();
  if (!auth) throw new Error("Firebase no está configurado.");
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const credential = await signInWithPopup(auth, provider);
  return credential.user;
}

export async function signOutFromFirebase(): Promise<void> {
  const auth = firebaseAuth();
  if (auth) await signOut(auth);
}
