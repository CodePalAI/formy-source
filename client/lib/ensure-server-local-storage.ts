if (import.meta.server) {
  try {
    // Access can throw on newer Node builds unless launched with a backing
    // localStorage file. Provide an in-memory shim for SSR-only tooling.
    void globalThis.localStorage
  } catch {
    const storage = new Map<string, string>()

    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => (storage.has(key) ? storage.get(key)! : null),
        setItem: (key: string, value: string) => {
          storage.set(key, String(value))
        },
        removeItem: (key: string) => {
          storage.delete(key)
        },
        clear: () => {
          storage.clear()
        },
        key: (index: number) => Array.from(storage.keys())[index] ?? null,
        get length() {
          return storage.size
        },
      },
    })
  }
}