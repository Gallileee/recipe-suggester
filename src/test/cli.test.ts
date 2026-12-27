import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/** Run a built script without any key, away from the project folder so that no .env is loaded. */
function run(script: string, args: string[], env: Record<string, string> = {}) {
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !/^(ANTHROPIC|OPENAI|GEMINI)_|^(PROVIDER|PORT|HOST|MAX_REQUESTS_PER_MINUTE)$/i.test(name)),
  );
  const path = fileURLToPath(new URL(`../${script}`, import.meta.url));
  return spawnSync(process.execPath, [path, ...args], { cwd: tmpdir(), env: { ...clean, ...env }, encoding: "utf8", timeout: 20_000 });
}

test("--demo prints labelled sample recipes without a key", () => {
  const { status, stdout, stderr } = run("cli.js", ["--demo", "eggs, rice"]);
  assert.equal(status, 0, stderr);
  assert.match(stderr, /^DEMO MODE: .*sample recipes, not AI answers/m);
  assert.match(stdout, /1\. Sample: /);
  assert.match(stdout, /\[x\] eggs/);
});

test("--demo --json keeps stdout valid JSON and the titles labelled", () => {
  const { stdout } = run("cli.js", ["--demo", "--json", "eggs"]);
  const recipes = JSON.parse(stdout) as { title: string }[];
  assert.equal(recipes.length, 3);
  assert.ok(recipes.every((r) => r.title.startsWith("Sample: ")));
});

test("--demo shows where a sample does not fit the request, and what the diet check is worth", () => {
  const { status, stdout, stderr } = run("cli.js", ["--demo", "-t", "20", "-d", "vegan", "eggs"]);
  assert.equal(status, 0);
  assert.match(stdout, /! Takes about 30 min, over your limit of 20 min\./);
  assert.match(stdout, /! "butter" does not look vegan\./);
  assert.match(stderr, /does not replace reading labels/);
});

test("--shopping-list adds one list for all recipes, as text and as JSON", () => {
  const text = run("cli.js", ["--demo", "-l", "eggs, rice, spinach"]);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /\nShopping list\n(- .+\n)*- garlic: 4 cloves\n/);
  assert.doesNotMatch(text.stdout, /^- eggs/m);
  const { recipes, shoppingList } = JSON.parse(run("cli.js", ["--demo", "--json", "-l", "eggs"]).stdout);
  assert.equal(recipes.length, 3);
  assert.ok(shoppingList.buy.some((i: { name: string; amount: string }) => i.name === "garlic" && i.amount === "4 cloves"));
});

test("without a key and without --demo the CLI fails and says what to do", () => {
  const { status, stdout, stderr } = run("cli.js", ["eggs"]);
  assert.equal(status, 1);
  assert.equal(stdout, "");
  assert.match(stderr, /No API key found.*--demo/);
});

test("bad options give a short error, not a stack trace", () => {
  for (const args of [["eggs", "--diet"], ["eggs", "--nope"], ["--demo", "eggs", "--servings", "two"], ["--demo", "eggs", "-t", "0"]]) {
    const { status, stdout, stderr } = run("cli.js", args);
    assert.equal(status, 1, args.join(" "));
    assert.equal(stdout, "");
    assert.match(stderr, /Error: /);
    assert.doesNotMatch(stderr, /\n\s+at /);
  }
});

test("the web server refuses settings it cannot use", () => {
  for (const env of [{ PORT: "abc" }, { MAX_REQUESTS_PER_MINUTE: "0" }] as Record<string, string>[]) {
    const { status, stderr } = run("server.js", ["--demo"], env);
    assert.equal(status, 1);
    assert.match(stderr, /must be a whole number/);
  }
});

test("the Anthropic SDK is not loaded for a run that does not ask Claude", () => {
  const dir = mkdtempSync(join(tmpdir(), "recipes-"));
  try {
    // Node writes the address of every loaded module here.
    assert.equal(run("cli.js", ["--demo", "eggs"], { NODE_V8_COVERAGE: dir }).status, 0);
    const loaded = readdirSync(dir).map((file) => readFileSync(join(dir, file), "utf8")).join();
    assert.match(loaded, /providers\/anthropic\.js/);
    assert.doesNotMatch(loaded, /@anthropic-ai\/sdk/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
