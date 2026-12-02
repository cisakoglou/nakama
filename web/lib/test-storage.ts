// Node 22+ defines its own global localStorage (undefined without --localstorage-file), which hides jsdom's in
// tests. Installs a plain in-memory Storage on the test window instead.
export function installMemoryStorage(): Storage {
  const data = new Map<string, string>();
  const storage = {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key: string) => data.get(key) ?? null,
    key: (index: number) => [...data.keys()][index] ?? null,
    removeItem: (key: string) => { data.delete(key); },
    setItem: (key: string, value: string) => { data.set(key, String(value)); },
  } as Storage;
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
  if (typeof window !== "undefined" && window !== globalThis) {
    Object.defineProperty(window, "localStorage", { value: storage, configurable: true, writable: true });
  }
  return storage;
}
