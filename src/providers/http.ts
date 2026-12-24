import { isTransientStatus, parseRetryAfter, ProviderError } from "./types.js";

const TIMEOUT_MS = 120_000;

/**
 * POST JSON with Node's built-in fetch and map failures to ProviderError.
 * Used for OpenAI and Gemini: their current SDKs need Node 20+/22+, plain HTTP works on Node 18.
 */
export async function postJson(
  providerName: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  cancelled?: AbortSignal,
  /** For an API that says in the error body how long to wait. */
  readWait?: (errorBody: unknown) => number | undefined,
): Promise<any> {
  let res: Response;
  let text: string;
  // By hand, because AbortSignal.any() is missing in Node 18.12.
  const controller = new AbortController();
  const cancel = () => controller.abort(cancelled?.reason);
  if (cancelled?.aborted) cancel();
  cancelled?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(() => controller.abort(new Error(`timed out after ${TIMEOUT_MS / 1000} s`)), TIMEOUT_MS);
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    text = await res.text(); // the connection can also drop while the body is being read
  } catch (err) {
    // Network failure or timeout - always worth retrying.
    throw new ProviderError(`${providerName}: network error (${(err as Error).message})`, true);
  } finally {
    clearTimeout(timer);
    cancelled?.removeEventListener("abort", cancel);
  }

  if (!res.ok) {
    const waits = [parseRetryAfter(res.headers.get("retry-after")), readWait?.(tryParse(text))].filter((ms) => ms !== undefined);
    throw new ProviderError(
      `${providerName} API error ${res.status}: ${extractErrorMessage(text)}`,
      isTransientStatus(res.status),
      res.status,
      waits.length > 0 ? Math.max(...waits) : undefined, // if they differ, the longer one is never too early
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError(`${providerName}: response was not valid JSON`, true);
  }
}

function tryParse(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function extractErrorMessage(text: string): string {
  return tryParse(text)?.error?.message ?? text.slice(0, 300);
}

/** Parse the model's JSON text answer; malformed output is treated as transient (a retry usually fixes it). */
export function parseModelJson(providerName: string, text: string | undefined): unknown {
  if (!text) throw new ProviderError(`${providerName}: empty response`, true);
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError(`${providerName}: model returned malformed JSON`, true);
  }
}
