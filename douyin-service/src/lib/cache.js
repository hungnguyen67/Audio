export class TtlCache {
  #entries = new Map();
  #inFlight = new Map();

  constructor({ ttlMs, maxEntries }) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  async getOrCreate(key, create) {
    const cached = this.#entries.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    if (cached) this.#entries.delete(key);

    const pending = this.#inFlight.get(key);
    if (pending) return pending;

    const promise = Promise.resolve().then(create);
    this.#inFlight.set(key, promise);
    try {
      const value = await promise;
      this.#entries.set(key, { value, expiresAt: Date.now() + this.ttlMs });
      while (this.#entries.size > this.maxEntries) {
        this.#entries.delete(this.#entries.keys().next().value);
      }
      return value;
    } finally {
      this.#inFlight.delete(key);
    }
  }
}
