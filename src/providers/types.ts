/** A JSON Schema object (plain JSON). */
export type JsonSchema = Record<string, unknown>;

export interface GenerateRequest {
  system: string;
  prompt: string;
  /** JSON Schema the response must follow (used by OpenAI and Gemini). */
  jsonSchema: JsonSchema;
  /** The ingredients again, as a list: demo mode has no model to read them from the prompt. */
  ingredients: string[];
  /** Aborted when nobody waits for the answer any more. */
  signal?: AbortSignal;
}

/** Upper bound on what one answer can cost, whatever the input asks for. */
export const MAX_OUTPUT_TOKENS = 16_000;

/** One AI vendor. `generate` returns the parsed JSON object produced by the model. */
export interface Provider {
  name: string;
  model: string;
  generate(req: GenerateRequest): Promise<unknown>;
}

/**
 * Normalized error thrown by every provider.
 * `transient` = worth retrying (rate limit, overload, 5xx, timeout, network error).
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly transient: boolean,
    readonly status?: number,
    /** How long the provider asked us to wait before the next try. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

/** Read a `Retry-After` header: seconds or an HTTP date. Undefined if there is none or it makes no sense. */
export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number | undefined {
  const text = value?.trim() ?? "";
  if (/^\d+(\.\d+)?$/.test(text)) return Math.ceil(Number(text) * 1000);
  // Date.parse accepts almost anything ("-5" is a year), so insist on the weekday every HTTP date starts with.
  const date = /^(mon|tue|wed|thu|fri|sat|sun)/i.test(text) ? Date.parse(text) : NaN;
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

export function isTransientStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || status >= 500;
}
