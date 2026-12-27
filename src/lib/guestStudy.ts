/**
 * What signing in does with what a guest studied on this device, when the
 * account has something of its own. An account without any always receives it.
 */
export type GuestStudy = "join" | "discard";

const KEY = "yuwenke:guest-discarded-at:v1";

/**
 * When the learner chose to keep only what their account has, or null. It is
 * kept until the account has said what it has, which can take until the next
 * visit. What the guest studied stays on this device for as long.
 */
export function guestDiscardedAt(): number | null {
  try {
    return Number(window.localStorage.getItem(KEY)) || null;
  } catch {
    return null;
  }
}

export function forgetGuestDiscarded(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Without storage there was nothing to remember either.
  }
}

/** Signs in with the learner's choice, which has to be known before Firebase reports the account. */
export async function signInWithGuest<T>(guest: GuestStudy, signIn: () => Promise<T>): Promise<T> {
  forgetGuestDiscarded();
  if (guest === "discard") {
    try {
      window.localStorage.setItem(KEY, String(Date.now()));
    } catch {
      // Without storage there is nothing of a guest to join either.
    }
  }
  try {
    return await signIn();
  } catch (error) {
    forgetGuestDiscarded();
    throw error;
  }
}
