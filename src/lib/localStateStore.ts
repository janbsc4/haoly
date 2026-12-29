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
  serialize?: (value: T) => unknown;
}

/** Values are never changed in place, so reading the same one twice returns the same object. */
export interface LocalStateStore<T> {
  readGuest: () => StorageResult<T>;
  writeGuest: (value: T) => boolean;
  clearGuest: () => boolean;
  readUser: (uid: string) => StorageResult<T>;
  writeUser: (uid: string, value: T) => boolean;
  clearUser: (uid: string) => boolean;
  readOutbox: (uid: string) => StorageResult<T>;
  writeOutbox: (uid: string, value: T) => boolean;
  clearOutbox: (uid: string) => boolean;
}

export function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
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
  serialize = (value) => value,
}: LocalStateStoreOptions<T>): LocalStateStore<T> {
  // The last value of each key, with the text it was saved as. The text is undefined
  // when the browser refused to save it: until it does, the value is only here.
  const held = new Map<string, { raw: string | null | undefined; value: T }>();

  const parseRaw = (raw: string | null): T => {
    if (!raw) return emptyValue();
    try {
      return parse(JSON.parse(raw)) ?? emptyValue();
    } catch {
      return emptyValue();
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
    const value = parseRaw(raw);
    held.set(key, { raw, value });
    return { value, available: true };
  };

  const write = (key: string, value: T): boolean => {
    const raw = JSON.stringify(serialize(value));
    try {
      const storage = availableStorage();
      if (!storage) throw new Error("No storage.");
      storage.setItem(key, raw);
      held.set(key, { raw, value });
      return true;
    } catch {
      held.set(key, { raw: undefined, value });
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
    writeUser: (uid, value) => write(`${userPrefix}${uid}`, value),
    clearUser: (uid) => remove(`${userPrefix}${uid}`),
    readOutbox: (uid) => read(`${outboxPrefix}${uid}`),
    writeOutbox: (uid, value) => write(`${outboxPrefix}${uid}`, value),
    clearOutbox: (uid) => remove(`${outboxPrefix}${uid}`),
  };
}
