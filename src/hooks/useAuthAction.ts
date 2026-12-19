import { useCallback, useState } from "react";

import { authErrorKey, type AuthErrorKey } from "../lib/accountAuth";

/**
 * Runs one auth request at a time for a form: disables it while pending and
 * keeps the localized error key of the last failure. Resolves true on success.
 */
export function useAuthAction() {
  const [pending, setPending] = useState(false);
  const [errorKey, setErrorKey] = useState<AuthErrorKey | null>(null);

  const run = useCallback(async (action: () => Promise<void>): Promise<boolean> => {
    setPending(true);
    setErrorKey(null);
    try {
      await action();
      return true;
    } catch (error) {
      setErrorKey(authErrorKey(error));
      return false;
    } finally {
      setPending(false);
    }
  }, []);

  return { pending, errorKey, run, clearError: () => setErrorKey(null) };
}
