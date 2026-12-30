import { readFile } from "node:fs/promises";
import http from "node:http";
import { dietNotice } from "./diet.js";
import type { Provider } from "./providers/index.js";
import {
  currentProvider,
  RecipeError,
  splitIngredients,
  suggestRecipes,
  validateRequest,
  type RecipeRequest,
  type SuggestOptions,
} from "./recipes.js";
import { CancelledError } from "./retry.js";

const MAX_BODY_BYTES = 10_000;

/** The only files the server ever reads from disk. */
const SCRIPT = "text/javascript; charset=utf-8";
const PAGES: Record<string, { file: string; type: string }> = {
  "/": { file: "../public/index.html", type: "text/html; charset=utf-8" },
  "/app.js": { file: "../public/app.js", type: SCRIPT },
  "/style.css": { file: "../public/style.css", type: "text/css; charset=utf-8" },
  // Built modules the page shares with the CLI.
  "/shopping.js": { file: "./shopping.js", type: SCRIPT },
  "/diet.js": { file: "./diet.js", type: SCRIPT },
  "/format.js": { file: "./format.js", type: SCRIPT },
  "/backup.js": { file: "./backup.js", type: SCRIPT },
  "/fridge.js": { file: "./fridge.js", type: SCRIPT },
  "/saved.js": { file: "./saved.js", type: SCRIPT },
  "/scale.js": { file: "./scale.js", type: SCRIPT },
  "/ingredients.js": { file: "./ingredients.js", type: SCRIPT },
};

const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'self'; " +
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
};

export interface AppOptions {
  /** Called per request, so a configuration error becomes a readable answer instead of a crash. */
  getProvider?: () => Provider;
  /** Recipe requests allowed per minute, for all visitors together. */
  maxRequestsPerMinute?: number;
  /** Refuse requests whose Host header is not this computer. */
  loopbackOnly?: boolean;
  retry?: SuggestOptions["retry"];
  totalMs?: number;
  log?: (message: string) => void;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

const STATUS_BY_KIND = { input: 400, config: 503, provider: 502 } as const;

/** The web UI and its API, not yet listening. */
export function createApp(options: AppOptions = {}): http.Server {
  const { getProvider = currentProvider, maxRequestsPerMinute = 10, loopbackOnly = true, retry, totalMs, log = console.warn } = options;
  const takeSlot = createLimiter(maxRequestsPerMinute, 60_000);

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (loopbackOnly && !isLoopbackHost(req.headers.host)) {
      // Otherwise a website could point its own domain at 127.0.0.1 and use this server (DNS rebinding).
      throw new HttpError(403, "This server only answers on localhost.");
    }
    const path = (req.url ?? "/").split("?")[0];

    if (req.method === "GET" && Object.hasOwn(PAGES, path)) {
      const { file, type } = PAGES[path];
      const content = await readFile(new URL(file, import.meta.url));
      res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": type, "Cache-Control": "no-cache" });
      res.end(content);
      return;
    }

    if (req.method === "GET" && path === "/api/status") {
      sendJson(res, 200, { mode: readMode(getProvider) });
      return;
    }

    if (req.method === "POST" && path === "/api/recipes") {
      const request = validateRequest(await readRecipeRequest(req));
      const provider = getProvider();
      // The browser closes the connection when the visitor presses Cancel or leaves the page.
      const cancelled = new AbortController();
      if (res.destroyed) return;
      res.once("close", () => { if (!res.writableFinished) cancelled.abort(); });
      takeSlot(); // last, so that typos and a missing key do not use up the limit
      const recipes = await suggestRecipes(request, {
        provider,
        retry: {
          onRetry: (attempt, delayMs, err) =>
            log(`Transient API error (${(err as Error).message}), retry ${attempt} in ${delayMs} ms`),
          ...retry,
        },
        totalMs,
        signal: cancelled.signal,
        onAskAgain: (problems) => log(`Asking again: ${problems.join(" ")}`),
      });
      sendJson(res, 200, { recipes, demo: provider.name === "demo", dietNotice: dietNotice(request.constraints.dietary) });
      return;
    }

    throw new HttpError(404, "Not found");
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      if (err instanceof HttpError) {
        sendJson(res, err.status, { error: err.message }, err.headers);
      } else if (err instanceof CancelledError) {
        log("Cancelled by the visitor, no further provider calls.");
      } else if (err instanceof RecipeError) {
        if (err.kind !== "input") log(`${err.message}${err.detail ? ` ${err.detail}` : ""}`);
        sendJson(res, STATUS_BY_KIND[err.kind], { error: err.message });
      } else {
        log(err instanceof Error ? (err.stack ?? err.message) : String(err));
        sendJson(res, 500, { error: "Something went wrong on the server." });
      }
    });
  });
  server.requestTimeout = 30_000; // time to receive a request, not to answer it
  return server;
}

function sendJson(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  if (res.destroyed) return;
  res.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

function readMode(getProvider: () => Provider): "demo" | "live" | "unconfigured" {
  try {
    return getProvider().name === "demo" ? "demo" : "live";
  } catch (err) {
    if (err instanceof RecipeError) return "unconfigured";
    throw err;
  }
}

/** Sliding window over all visitors: the point is to cap spending, not to be fair between them. */
function createLimiter(max: number, windowMs: number): () => void {
  let started: number[] = [];
  return () => {
    const now = Date.now();
    started = started.filter((time) => now - time < windowMs);
    if (started.length >= max) {
      const seconds = Math.ceil((started[0] + windowMs - now) / 1000);
      throw new HttpError(429, `Too many requests. Try again in ${seconds} s.`, { "Retry-After": String(seconds) });
    }
    started.push(now);
  };
}

export function isLoopbackHost(host: string | undefined): boolean {
  return /^(localhost|127\.0\.0\.1|\[?::1\]?)(:\d+)?$/i.test(host ?? "");
}

async function readRecipeRequest(req: http.IncomingMessage): Promise<RecipeRequest> {
  // Browsers let any website post text/plain or form data here; JSON needs a permission we never give.
  if (!/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? "")) {
    throw new HttpError(415, "Send the request as application/json.");
  }
  let body: unknown;
  try {
    body = JSON.parse(await readBody(req));
  } catch (err) {
    throw err instanceof HttpError ? err : new RecipeError("Request body must be valid JSON.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new RecipeError("Request body must be a JSON object.");
  }
  const fields = body as Record<string, unknown>;
  return {
    ingredients: readIngredients(fields.ingredients),
    constraints: {
      dietary: readText(fields.dietary, "Dietary restriction"),
      cuisine: readText(fields.cuisine, "Cuisine"),
      maxCookTimeMinutes: readNumber(fields.maxCookTimeMinutes, "Max cook time"),
      servings: readNumber(fields.servings, "Servings"),
    },
  };
}

/** Collects bytes, not strings: a character can be split between two chunks. */
function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) {
        chunks.push(chunk);
      } else {
        // The rest is dropped as it arrives, so the client can still read the answer.
        chunks.length = 0;
        reject(new HttpError(413, "Request body is too large.", { Connection: "close" }));
      }
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function readIngredients(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  const items: unknown[] = Array.isArray(value) ? value : [value];
  return items.flatMap((item) => {
    if (typeof item !== "string") throw new RecipeError("Ingredients must be text.");
    return splitIngredients(item);
  });
}

function readText(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new RecipeError(`${label} must be text.`);
  return value;
}

function readNumber(value: unknown, label: string): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "number" && typeof value !== "string") throw new RecipeError(`${label} must be a number.`);
  return Number(value);
}
