/** This browser's storage, or null where it is blocked: some browsers throw at the first mention of it, which must never stop the viewer from opening. */
export function deviceStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}
