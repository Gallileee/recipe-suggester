import { ProviderError } from "./providers/types.js";

export interface RetryOptions {
  /** Retries after the first attempt. */
  retries: number;
  baseDelayMs: number;
  /** The longest `Retry-After` worth waiting for. When a provider asks for more, the request ends instead. */
  maxRetryAfterMs?: number;
  onRetry?: (attempt: number, delayMs: number, err: unknown) => void;
  /** Aborted when nobody wants the answer any more. */
  signal?: AbortSignal;
  /** When to be done, on the `performance.now()` clock. */
  deadline?: number;
}

/** Nobody is waiting for the answer any more. */
export class CancelledError extends Error {
  constructor() {
    super("The request was cancelled.");
  }
}

export class TimeLimitError extends Error {
  constructor(readonly limitMs: number) {
    super(`No answer within ${Math.round(limitMs / 1000)} s.`);
  }
}

/** Providers mark rate limits, overload, 5xx, timeouts, network errors and malformed output as transient. */
export function isTransient(err: unknown): boolean {
  return err instanceof ProviderError && err.transient;
}

/** The promise, or the signal's reason as soon as it aborts, even if the work behind the promise ignores the signal. */
export async function orAborted<T>(start: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return start();
  if (signal.aborted) throw signal.reason;
  let onAbort = () => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([start(), aborted]);
  } catch (err) {
    throw signal.aborted ? signal.reason : err; // a provider reports our own abort as a network error
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

async function wait(ms: number, signal?: AbortSignal): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await orAborted(() => new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); }), signal);
  } finally {
    clearTimeout(timer);
  }
}

export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions): Promise<T> {
  const { maxRetryAfterMs = 60_000, deadline = Infinity, signal } = opts;
  for (let attempt = 0; ; attempt++) {
    try {
      return await orAborted(fn, signal);
    } catch (err) {
      if (signal?.aborted || attempt >= opts.retries || !isTransient(err)) throw err;
      const asked = (err as ProviderError).retryAfterMs ?? 0;
      // Exponential backoff with jitter: base, 2*base, 4*base ... (+0-25 %), but never earlier than the provider asked.
      const backoff = opts.baseDelayMs * 2 ** attempt * (1 + Math.random() * 0.25);
      const delayMs = Math.round(Math.max(backoff, asked));
      // Coming back too early would only be refused again, so a wait that does not fit ends the request now.
      if (asked > maxRetryAfterMs || performance.now() + delayMs >= deadline) throw err;
      opts.onRetry?.(attempt + 1, delayMs, err);
      await wait(delayMs, signal);
    }
  }
}

/** Run `fn` with a signal that aborts after `limitMs`, or as soon as `outer` does. */
export async function withTimeLimit<T>(limitMs: number, outer: AbortSignal | undefined, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort(new CancelledError());
  if (outer?.aborted) cancel();
  outer?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => controller.abort(new TimeLimitError(limitMs)), limitMs);
  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener("abort", cancel);
  }
}
