/**
 * Tiny namespaced in-memory TTL cache
 */
class TTLCache {
  constructor(namespace) {
    this.ns = namespace;
    this.map = new Map();
  }
  get(key) {
    const k = `${this.ns}:${key}`;
    const v = this.map.get(k);
    if (!v) return null;
    if (v.expiresAt < Date.now()) {
      this.map.delete(k);
      return null;
    }
    return v.value;
  }
  set(key, value, ttlMs) {
    const k = `${this.ns}:${key}`;
    this.map.set(k, { value, expiresAt: Date.now() + (ttlMs || 0) });
  }
}

const globalCaches = new Map();
function getCache(ns) {
  if (!globalCaches.has(ns)) globalCaches.set(ns, new TTLCache(ns));
  return globalCaches.get(ns);
}

module.exports = { TTLCache, getCache };
