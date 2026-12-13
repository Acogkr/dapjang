export const REQUEST_TIMEOUT_MS = 60_000;

// The deadline includes reading the response body, not only receiving headers.
// Aborting a browser request does not imply that the server rolled it back.
export async function withRequestDeadline<T>(request: (signal: AbortSignal) => Promise<T>, options: {
  signal?: AbortSignal;
  timeoutMs?: number;
} = {}): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) throw options.signal.reason;
  options.signal?.addEventListener("abort", abort, { once: true });
  let rejectAborted: (reason: unknown) => void = () => {};
  const aborted = new Promise<never>((_, reject) => { rejectAborted = reject; });
  const onAbort = () => rejectAborted(controller.signal.reason);
  controller.signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    const error = new Error("응답이 늦어지고 있어요. 연결을 확인한 뒤 다시 시도해주세요.");
    error.name = "TimeoutError";
    controller.abort(error);
  }, options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  try { return await Promise.race([request(controller.signal), aborted]); }
  finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", abort);
    controller.signal.removeEventListener("abort", onAbort);
  }
}
