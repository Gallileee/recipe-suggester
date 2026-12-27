import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { createAnthropicProvider } from "../providers/anthropic.js";
import { createDemoProvider } from "../providers/demo.js";
import { createGeminiProvider } from "../providers/gemini.js";
import { createProvider, resolveProviderName } from "../providers/index.js";
import { createOpenAIProvider } from "../providers/openai.js";
import { parseRetryAfter, ProviderError } from "../providers/types.js";
import { ResponseSchema, suggestRecipes } from "../recipes.js";
import { sampleRecipe } from "./helpers.js";

// No test may reach a real API: fetch fails unless a test replaces it.
const blockedFetch: typeof fetch = async (url) => assert.fail(`unexpected network call to ${url}`);
globalThis.fetch = blockedFetch;
afterEach(() => {
  globalThis.fetch = blockedFetch;
});

const request = { system: "SYSTEM", prompt: "PROMPT", jsonSchema: {}, ingredients: ["eggs"] };
const answer = { recipes: [sampleRecipe] };

interface Call { url: string; headers: Headers; body: any }

/** Answer every fetch with this, and record the calls. */
function stubFetch(status: number, body: unknown, extraHeaders: Record<string, string> = {}): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json", ...extraHeaders },
    });
  };
  return calls;
}

const openaiText = (text: string) => ({ status: "completed", output: [{ content: [{ type: "output_text", text }] }] });
const geminiText = (text: string) => ({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] });
const anthropicMessage = (stop_reason: string, text = JSON.stringify(answer)) => ({
  id: "m", type: "message", role: "assistant", model: "m", stop_reason, content: [{ type: "text", text }], usage: {},
});
// The SDK keeps the fetch it finds when it is created, so look the current one up on every call.
const anthropic = () =>
  createAnthropicProvider(
    ResponseSchema,
    new Anthropic({ apiKey: "test-key", maxRetries: 0, fetch: (url, init) => globalThis.fetch(url, init) }),
  );

const failsWith = (transient: boolean, status?: number) => (err: unknown) => {
  assert.ok(err instanceof ProviderError, String(err));
  assert.equal(err.transient, transient, err.message);
  assert.equal(err.status, status);
  return true;
};

test("every provider sends the prompt with its key in a header and returns the parsed answer", async () => {
  let calls = stubFetch(200, openaiText(JSON.stringify(answer)));
  assert.deepEqual(await createOpenAIProvider("test-key").generate(request), answer);
  assert.equal(calls[0].headers.get("authorization"), "Bearer test-key");
  assert.equal(calls[0].body.input, "PROMPT");
  assert.ok(calls[0].body.max_output_tokens > 0);

  calls = stubFetch(200, geminiText(JSON.stringify(answer)));
  assert.deepEqual(await createGeminiProvider("test-key").generate(request), answer);
  assert.equal(calls[0].headers.get("x-goog-api-key"), "test-key");
  assert.doesNotMatch(calls[0].url, /test-key/);
  assert.ok(calls[0].body.generationConfig.maxOutputTokens > 0);

  calls = stubFetch(200, anthropicMessage("end_turn"));
  assert.deepEqual(await anthropic().generate(request), answer);
  assert.equal(calls[0].body.messages[0].content, "PROMPT");
  assert.ok(calls[0].body.max_tokens > 0);
});

test("HTTP errors are transient only when a retry can help", async () => {
  for (const [status, transient] of [[400, false], [401, false], [404, false], [429, true], [500, true], [529, true]] as const) {
    stubFetch(status, { error: { message: "nope" } });
    for (const provider of [createOpenAIProvider("k"), createGeminiProvider("k"), anthropic()]) {
      await assert.rejects(provider.generate(request), failsWith(transient, status), `${provider.name} ${status}`);
    }
  }
});

test("parseRetryAfter reads seconds and HTTP dates and ignores nonsense", () => {
  const now = Date.parse("Tue, 22 Dec 2026 10:00:00 GMT");
  const cases: [string | null, number | undefined][] = [
    ["0", 0], [" 30 ", 30_000], ["1.5", 1500], ["Tue, 22 Dec 2026 10:00:20 GMT", 20_000], ["Tuesday, 22-Dec-26 10:01:00 GMT", 60_000],
    ["Tue, 22 Dec 2026 09:00:00 GMT", 0], [null, undefined], ["", undefined], ["-5", undefined], ["soon", undefined], ["Sunny", undefined], ["1e3", undefined],
  ];
  for (const [value, expected] of cases) assert.equal(parseRetryAfter(value, now), expected, String(value));
});

test("every provider passes Retry-After on", async () => {
  stubFetch(429, { error: { message: "slow down" } }, { "Retry-After": "7" });
  for (const provider of [createOpenAIProvider("k"), createGeminiProvider("k"), anthropic()]) {
    await assert.rejects(provider.generate(request), (err: unknown) => err instanceof ProviderError && err.retryAfterMs === 7000, provider.name);
  }
});

test("Gemini's waiting time is read from the error body", async () => {
  const wait = async (details: unknown, headers: Record<string, string> = {}) => {
    stubFetch(429, { error: { message: "quota", status: "RESOURCE_EXHAUSTED", details } }, headers);
    const err = await createGeminiProvider("k").generate(request).then(() => assert.fail("no error"), (e: unknown) => e);
    assert.ok(err instanceof ProviderError && err.transient);
    return err.retryAfterMs;
  };
  const info = (retryDelay: unknown) => ({ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay });
  assert.equal(await wait([{ "@type": "type.googleapis.com/google.rpc.QuotaFailure" }, info("34s")]), 34_000);
  assert.equal(await wait([info("34.074824224s")]), 34_075);
  assert.equal(await wait([info("5s")], { "Retry-After": "20" }), 20_000); // the longer one, never too early
  assert.equal(await wait([info("20s")], { "Retry-After": "5" }), 20_000);
  for (const details of [undefined, null, "34s", {}, [null], [info(34)], [info("-5s")], [info("soon")], [info("1e9s")], [{ "@type": "other", retryDelay: "3s" }]]) {
    assert.equal(await wait(details), undefined, JSON.stringify(details));
  }
  assert.equal(await wait([], { "Retry-After": "7" }), 7000);
});

test("aborting the signal aborts every provider's HTTP request", async () => {
  for (const provider of [createOpenAIProvider("k"), createGeminiProvider("k"), anthropic()]) {
    let aborted = false;
    const controller = new AbortController();
    globalThis.fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init!.signal!.addEventListener("abort", () => { aborted = true; reject(new DOMException("aborted", "AbortError")); });
        controller.abort();
      });
    await assert.rejects(provider.generate({ ...request, signal: controller.signal }), ProviderError, provider.name);
    assert.ok(aborted, provider.name);
  }
});

test("Gemini's 400 for a bad key counts as an invalid key", async () => {
  stubFetch(400, { error: { message: "API key not valid. Please pass a valid API key." } });
  await assert.rejects(createGeminiProvider("k").generate(request), failsWith(false, 401));
});

test("refusals are final, cut-off and malformed answers are retried", async () => {
  const cases = [
    [createOpenAIProvider("k"), { output: [{ content: [{ type: "refusal", refusal: "no" }] }] }, false],
    [createOpenAIProvider("k"), { status: "incomplete", incomplete_details: { reason: "content_filter" } }, false],
    [createOpenAIProvider("k"), { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }, true],
    [createOpenAIProvider("k"), openaiText("{not json"), true],
    [createOpenAIProvider("k"), "<html>", true],
    [createGeminiProvider("k"), { promptFeedback: { blockReason: "SAFETY" } }, false],
    [createGeminiProvider("k"), { candidates: [{ finishReason: "SAFETY" }] }, false],
    [createGeminiProvider("k"), { candidates: [{ finishReason: "MAX_TOKENS" }] }, true],
    [createGeminiProvider("k"), {}, true],
    [anthropic(), anthropicMessage("refusal"), false],
    [anthropic(), anthropicMessage("max_tokens"), true],
  ] as const;
  for (const [provider, body, transient] of cases) {
    stubFetch(200, body);
    await assert.rejects(provider.generate(request), failsWith(transient), `${provider.name} ${JSON.stringify(body)}`);
  }
});

test("a dropped connection is transient, also while the body is being read", async () => {
  globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(createOpenAIProvider("k").generate(request), failsWith(true));

  globalThis.fetch = async () =>
    new Response(new ReadableStream({ start: (controller) => controller.error(new TypeError("terminated")) }));
  await assert.rejects(createOpenAIProvider("k").generate(request), failsWith(true));
});

test("demo mode is only used when asked for", () => {
  assert.equal(resolveProviderName({ PROVIDER: "demo" }), "demo");
  assert.equal(resolveProviderName({ PROVIDER: "demo", OPENAI_API_KEY: "o" }), "demo");
  assert.throws(() => resolveProviderName({}), /No API key found/);
  assert.throws(() => resolveProviderName({ ANTHROPIC_API_KEY: "" }), /No API key found/);
  assert.throws(() => resolveProviderName({ PROVIDER: "gemini" }), /GEMINI_API_KEY is missing/);
  assert.equal(createProvider(ResponseSchema, { OPENAI_API_KEY: "o" }).name, "openai");
});

test("demo recipes pass the same validation, are labelled, and never use the network", async () => {
  globalThis.fetch = async () => assert.fail("demo mode called the network");
  const recipes = await suggestRecipes(
    { ingredients: ["Egg", "rice", "cheddar cheese", "tomato"], constraints: {} },
    { provider: createDemoProvider() },
  );
  assert.equal(recipes.length, 3);
  for (const recipe of recipes) assert.match(recipe.title, /^Sample: /);
  const have = recipes.flatMap((r) => r.ingredients.filter((i) => i.inFridge).map((i) => i.name));
  assert.deepEqual(have, ["cooked rice", "eggs", "tomatoes", "eggs", "cheese"]);
});

test("Claude is asked with the key from the environment, once per call", async (t) => {
  const before = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "test-key";
  t.after(() => {
    if (before === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = before;
  });
  const provider = createProvider(ResponseSchema);

  const calls = stubFetch(529, { type: "error", error: { type: "overloaded_error", message: "Overloaded" } });
  await assert.rejects(provider.generate(request), failsWith(true, 529));
  assert.equal(calls.length, 1); // the SDK does not retry on its own
  assert.equal(calls[0].headers.get("authorization"), "Bearer test-key");
});
