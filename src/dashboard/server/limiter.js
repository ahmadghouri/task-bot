// Counts tries inside a fixed time window. Tries while blocked are not counted, so a block always ends by itself.
export function createLimiter({ max, windowMs, maxKeys = 10_000 }) {
  const windows = new Map(); // oldest first
  const current = (key) => {
    const w = windows.get(key);
    if (w && w.until > Date.now()) return w;
    windows.delete(key);
  };
  return {
    // Milliseconds to wait, 0 = free.
    wait(key) {
      const w = current(key);
      return w && w.count >= max ? w.until - Date.now() : 0;
    },
    add(key) {
      const w = current(key);
      if (w) return void w.count++;
      if (windows.size >= maxKeys) windows.delete(windows.keys().next().value);
      windows.set(key, { count: 1, until: Date.now() + windowMs });
    },
    refund(key) {
      const w = current(key);
      if (w && w.count > 0) w.count--;
    },
    clear: (key) => void windows.delete(key),
  };
}
