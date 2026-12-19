import type { Locale } from "../types";

const KEY_PREFIX = "yuwenke:conversation:v1:";

export function conversationStorageKey(owner: string, locale: Locale) {
  return `${KEY_PREFIX}${owner}:${locale}`;
}

/**
 * Removes every saved conversation of one account, for account deletion.
 * Kept apart from the chat code so the study app can call it without loading it.
 */
export function clearConversations(owner: string): void {
  try {
    const storage = window.localStorage;
    const ownKeys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
      .filter((key): key is string => key?.startsWith(`${KEY_PREFIX}${owner}:`) ?? false);
    for (const key of ownKeys) storage.removeItem(key);
  } catch {
    // Local chat history is optional.
  }
}
