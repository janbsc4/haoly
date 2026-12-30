export interface StorageResult<T> {
  value: T;
  /** False when the browser refuses to read or save it, so that it ends with the page. */
  available: boolean;
}

interface LocalStateStoreOptions<T> {
  guestKey: string;
  userPrefix: string;
  outboxPrefix: string;
  emptyValue: () => T;
  parse: (value: unknown) => T | undefined;
  serialize?: (value: T) => object | null;
}

/** Values are never changed in place, so reading the same one twice returns the same object. */
export interface LocalStateStore<T> {
  readGuest: () => StorageResult<T>;
  writeGuest: (value: T) => boolean;
  clearGuest: () => boolean;
  readUser: (uid: string) => StorageResult<T>;
  /** Up to what server time `readUser` was read from the account, or 0. */
  readCursor: (uid: string) => number;
  /** The cursor is saved in the same place as the value, so neither can be saved without the other. */
  writeUser: (uid: string, value: T, cursor?: number) => boolean;
  clearUser: (uid: string) => boolean;
  readOutbox: (uid: string) => StorageResult<T>;
  writeOutbox: (uid: string, value: T) => boolean;
  clearOutbox: (uid: string) => boolean;
}

export function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

/** A calendar day as YYYY-MM-DD. */
export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isDayList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((day) => typeof day === "string" && DAY_PATTERN.test(day));
}

function availableStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function createLocalStateStore<T>({
  guestKey,
  userPrefix,
  outboxPrefix,
  emptyValue,
  parse,
  serialize = (value) => value as object | null,
}: LocalStateStoreOptions<T>): LocalStateStore<T> {
  // The last value of each key, with the text it was saved as. The text is undefined
  // when the browser refused to save it: until it does, the value is only here.
  const held = new Map<string, { raw: string | null | undefined; value: T; cursor: number }>();

  const parseRaw = (raw: string | null): { value: T; cursor: number } => {
    const nothing = { value: emptyValue(), cursor: 0 };
    if (!raw) return nothing;
    try {
      const saved = JSON.parse(raw) as { cursor?: unknown } | null;
      const value = parse(saved);
      if (value === undefined) return nothing;
      return { value, cursor: isNonNegativeInt(saved?.cursor) ? saved.cursor : 0 };
    } catch {
      return nothing;
    }
  };

  const read = (key: string): StorageResult<T> => {
    const last = held.get(key);
    if (last && last.raw === undefined) return { value: last.value, available: false };
    let raw: string | null;
    try {
      const storage = availableStorage();
      if (!storage) return { value: emptyValue(), available: false };
      raw = storage.getItem(key);
    } catch {
      return { value: emptyValue(), available: false };
    }
    if (last?.raw === raw) return { value: last.value, available: true };
    const saved = parseRaw(raw);
    held.set(key, { raw, ...saved });
    return { value: saved.value, available: true };
  };

  const write = (key: string, value: T, cursor = 0): boolean => {
    const raw = JSON.stringify(cursor ? { ...serialize(value), cursor } : serialize(value));
    try {
      const storage = availableStorage();
      if (!storage) throw new Error("No storage.");
      storage.setItem(key, raw);
      held.set(key, { raw, value, cursor });
      return true;
    } catch {
      held.set(key, { raw: undefined, value, cursor });
      return false;
    }
  };

  const remove = (key: string): boolean => {
    held.delete(key);
    const storage = availableStorage();
    if (!storage) return false;
    try {
      storage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  };

  return {
    readGuest: () => read(guestKey),
    writeGuest: (value) => write(guestKey, value),
    clearGuest: () => remove(guestKey),
    readUser: (uid) => read(`${userPrefix}${uid}`),
    readCursor: (uid) => {
      const key = `${userPrefix}${uid}`;
      read(key);
      return held.get(key)?.cursor ?? 0;
    },
    writeUser: (uid, value, cursor) => write(`${userPrefix}${uid}`, value, cursor),
    clearUser: (uid) => remove(`${userPrefix}${uid}`),
    readOutbox: (uid) => read(`${outboxPrefix}${uid}`),
    writeOutbox: (uid, value) => write(`${outboxPrefix}${uid}`, value),
    clearOutbox: (uid) => remove(`${outboxPrefix}${uid}`),
  };
}
