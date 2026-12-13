type Snapshot = { usage: { resetsAt: string } | null };
export type ProfileSync = { refresh: () => Promise<void>; invalidate: () => void; idle: () => void; dispose: () => void };
type Options<T> = {
  load: () => Promise<T>;
  apply: (value: T) => void;
  onError: (error: unknown) => void;
  isBusy: () => boolean;
  window: EventTarget;
  document: EventTarget & { visibilityState: string };
  now?: () => number;
  setTimer?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
};

// Refresh account state without allowing an older read to overwrite a mutation.
export function createProfileSync<T extends Snapshot>(options: Options<T>): ProfileSync {
  const now = options.now ?? Date.now;
  const setTimer = options.setTimer ?? setTimeout;
  const clearTimer = options.clearTimer ?? clearTimeout;
  let generation = 0, disposed = false, queued = false;
  let inFlight: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function schedule(value: T) {
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
    const reset = Date.parse(value.usage?.resetsAt ?? "");
    if (!Number.isFinite(reset)) return;
    // A clock ahead of the server must not cause an immediate request loop.
    timer = setTimer(() => { timer = undefined; void refresh(); }, Math.min(2147483647, reset > now() ? reset - now() + 100 : 60000));
  }
  function refresh(): Promise<void> {
    if (disposed) return Promise.resolve();
    if (options.isBusy()) { queued = true; return Promise.resolve(); }
    if (inFlight) return inFlight;
    queued = false;
    const version = ++generation;
    const request = Promise.resolve().then(options.load).then(value => {
      if (disposed || version !== generation) return;
      if (options.isBusy()) { queued = true; return; }
      options.apply(value);
      schedule(value);
    }).catch(error => {
      if (!disposed && version === generation) options.onError(error);
    }).finally(() => {
      if (inFlight === request) { inFlight = null; idle(); }
    });
    inFlight = request;
    return request;
  }
  function idle() { if (queued && !options.isBusy() && !disposed) void refresh(); }
  function onReturn() { if (options.document.visibilityState === "visible") void refresh(); }
  options.window.addEventListener("focus", onReturn);
  options.window.addEventListener("online", onReturn);
  options.document.addEventListener("visibilitychange", onReturn);
  void refresh();
  return {
    refresh, idle,
    invalidate() { generation++; if (inFlight) { queued = true; inFlight = null; } },
    dispose() {
      disposed = true; generation++; inFlight = null;
      if (timer !== undefined) clearTimer(timer);
      options.window.removeEventListener("focus", onReturn);
      options.window.removeEventListener("online", onReturn);
      options.document.removeEventListener("visibilitychange", onReturn);
    },
  };
}
