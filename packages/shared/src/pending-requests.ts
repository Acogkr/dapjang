export const PENDING_REQUEST_KEY = "reply.pending-request";
export const PENDING_TICKET_KEY = "reply.pending-ticket";
type StorageAccess = () => Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Receipt = { owner: string; fingerprint: string; requestId: string };
const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;

// Retain only a request receipt in this tab; never persist a prompt or image.
export function createPendingRequests(storage: StorageAccess, key = PENDING_REQUEST_KEY) {
  let memory: Receipt | null = null;
  let hydrated = false;
  function read(): Receipt | null {
    if (hydrated) return memory;
    hydrated = true;
    try {
      const value = JSON.parse(storage().getItem(key) || "null");
      if (typeof value?.owner === "string" && typeof value?.fingerprint === "string" && /^[\da-f]{64}$/.test(value.fingerprint) && typeof value?.requestId === "string" && uuid.test(value.requestId)) memory = value;
    } catch { /* Storage is optional; in-page retries still share memory. */ }
    return memory;
  }
  return {
    async id(owner: string, signature: string) {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(signature));
      const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
      const prior = read();
      if (prior?.owner === owner && prior.fingerprint === fingerprint) { memory = prior; return prior.requestId; }
      const next = { owner, fingerprint, requestId: crypto.randomUUID() };
      memory = next;
      try { storage().setItem(key, JSON.stringify(next)); } catch { /* optional storage */ }
      return next.requestId;
    },
    clear() { hydrated = true; memory = null; try { storage().removeItem(key); } catch { /* optional storage */ } },
  };
}

export function clearPendingRequestStorage(storage: StorageAccess) {
  for (const key of [PENDING_REQUEST_KEY, PENDING_TICKET_KEY]) {
    try { storage().removeItem(key); } catch { /* optional storage */ }
  }
}
