import assert from "node:assert/strict";
import { test } from "node:test";
import { ProviderError, type Provider } from "../providers/types.js";
import { RecipeError, suggestRecipes, type SuggestOptions } from "../recipes.js";
import { CancelledError, withRetry } from "../retry.js";
import { fakeProvider, sampleRecipe } from "./helpers.js";

const busy = (retryAfterMs?: number) => new ProviderError("busy", true, 429, retryAfterMs);
const never = () => new Promise<never>(() => {});
const suggest = (generate: Provider["generate"], opts: SuggestOptions = {}, maxCookTimeMinutes?: number) =>
  suggestRecipes({ ingredients: ["eggs"], constraints: { maxCookTimeMinutes } }, { provider: fakeProvider(generate), retry: { baseDelayMs: 1 }, ...opts });

test("Retry-After is a minimum: the next attempt never comes earlier", async () => {
  const delays: number[] = [];
  let calls = 0;
  const started = performance.now();
  await withRetry(async () => { if (++calls === 1) throw busy(80); }, { retries: 3, baseDelayMs: 1, onRetry: (_n, delay) => delays.push(delay) });
  assert.deepEqual(delays, [80]);
  assert.ok(performance.now() - started >= 75);
  await assert.rejects(withRetry(async () => { throw busy(1); }, { retries: 1, baseDelayMs: 20, onRetry: (_n, delay) => delays.push(delay) }));
  assert.ok(delays[1] >= 20); // a short Retry-After does not cut the backoff
});

test("a Retry-After over the cap ends the request at once and says how long to wait", async () => {
  let calls = 0;
  await assert.rejects(
    suggest(async () => { calls++; throw busy(300_000); }),
    (err: unknown) => err instanceof RecipeError && err.kind === "provider" && /asks to wait 5 min/.test(err.message),
  );
  assert.equal(calls, 1);
});

test("an absurd Retry-After gives a readable message", async () => {
  for (const wait of [Infinity, 69_890_092 * 3_600_000, 25 * 3_600_000]) {
    await assert.rejects(suggest(async () => { throw busy(wait); }), /asks to wait more than a day before/);
  }
});

test("a wait that does not fit into the time limit is not started", async () => {
  const started = performance.now();
  await assert.rejects(suggest(async () => { throw busy(5_000); }, { totalMs: 2_000 }), /asks to wait 5 s/);
  assert.ok(performance.now() - started < 1_000);
});

test("the time limit covers an attempt that never answers, and aborts it", async () => {
  let signal: AbortSignal | undefined;
  await assert.rejects(
    suggest((req) => { signal = req.signal; return never(); }, { totalMs: 50 }),
    (err: unknown) => err instanceof RecipeError && err.kind === "provider" && /No answer within/.test(err.message),
  );
  assert.ok(signal?.aborted);
});

test("when asking again runs out of time, the first answer is returned", async () => {
  let calls = 0;
  const recipes = await suggest(async () => (++calls === 1 ? { recipes: [sampleRecipe] } : never()), { totalMs: 100 }, 5);
  assert.equal(calls, 2);
  assert.equal(recipes[0].notes[0].kind, "time");
});

test("cancelling ends an attempt, a wait and asking again, without another call", async () => {
  const slow = { recipes: [sampleRecipe] };
  const scenarios: Provider["generate"][] = [never, async () => { throw busy(10_000); }];
  for (const generate of scenarios) {
    let calls = 0;
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 30);
    await assert.rejects(suggest((req) => { calls++; return generate(req); }, { signal: controller.signal }), CancelledError);
    assert.equal(calls, 1);
  }
  let calls = 0;
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 30);
  await assert.rejects(suggest(async () => (++calls === 1 ? slow : never()), { signal: controller.signal }, 5), CancelledError);
  assert.equal(calls, 2);
});

test("a request cancelled before it starts costs nothing", async () => {
  await assert.rejects(suggest(async () => assert.fail("called"), { signal: AbortSignal.abort() }), CancelledError);
});
