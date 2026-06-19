// Tiny pub/sub event bus shared across modules.
class Bus {
  constructor() { this.map = new Map(); }
  on(evt, fn) {
    if (!this.map.has(evt)) this.map.set(evt, new Set());
    this.map.get(evt).add(fn);
    return () => this.off(evt, fn);
  }
  off(evt, fn) { this.map.get(evt)?.delete(fn); }
  emit(evt, ...args) { this.map.get(evt)?.forEach(fn => fn(...args)); }
}

export const bus = new Bus();
