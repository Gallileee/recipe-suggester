import assert from "node:assert/strict";
import { test } from "node:test";
import { BACKUP_LIMITS, BackupError, backupText, importInto, readBackup, undoImport } from "../backup.js";
import type { SavedRecipe } from "../saved.js";
import { sampleRecipe } from "./helpers.js";

function saved(title: string, { diets = [], warning, servings = 2, day = 1 }: { diets?: string[]; warning?: string; servings?: number; day?: number } = {}): SavedRecipe {
  return {
    recipe: { ...sampleRecipe, title, notes: warning ? [{ kind: "diet", text: warning }] : [] },
    diets, servings, savedAt: `2026-12-0${day}T10:00:00.000Z`,
  };
}
const file = (recipes: unknown, more: object = {}) => JSON.stringify({ app: "recipe-suggester", version: 1, recipes, ...more });
const titles = (items: SavedRecipe[]) => items.map((item) => item.recipe.title);

test("a backup gives back exactly what was saved", () => {
  const doubtful = saved("Křupavé brambory 🥔", { diets: ["vegan"], warning: "careful", servings: 7 });
  doubtful.recipe.ingredients = [{ name: "eggs", quantity: "2", inFridge: true, doubtful: true }];
  const items = [doubtful, saved("Soup")];
  assert.deepEqual(readBackup(backupText(items)), { items, repeated: 0, unreadable: 0 });
});

test("a file that is not a backup is refused with a reason", () => {
  const cases: [string, RegExp][] = [
    ["", /damaged/], ['{"app":"recipe-suggester","vers', /damaged/], ["Saved recipes\nIngredient names", /only for reading/],
    ["null", /not a backup/], ["[]", /not a backup/], ['"text"', /not a backup/], ['{"recipes":[]}', /not a backup/],
    [file({}), /not a backup/], [file([], { version: "1" }), /not a backup/], [file([], { version: 2 }), /newer version/],
    ["[".repeat(200_000), /damaged/],
  ];
  for (const [text, message] of cases) {
    assert.throws(() => readBackup(text), (err) => err instanceof BackupError && message.test(err.message), text.slice(0, 60));
  }
});

test("one bad entry does not block the rest, and unknown fields are not taken over", () => {
  const good = saved("Soup");
  const bad = [
    null, {}, { ...good, savedAt: "yesterday" }, { ...good, servings: -1 },
    { ...good, recipe: { ...good.recipe, notes: [{ kind: "new kind", text: "contains nuts" }] } }, // never drop a warning silently
    { ...good, recipe: { ...good.recipe, steps: Array(BACKUP_LIMITS.listLength + 1).fill("Stir.") } },
    { ...good, recipe: { ...good.recipe, title: "x".repeat(BACKUP_LIMITS.recipeLength) } },
  ];
  const odd = JSON.parse(`{"__proto__": {"polluted": 1}, "extra": 1}`) as object;
  const read = readBackup(file([...bad, { ...good, ...odd, recipe: { ...good.recipe, html: "<b>" } }]));
  assert.deepEqual(read, { items: [good], repeated: 0, unreadable: bad.length });
  assert.equal(({} as { polluted?: number }).polluted, undefined);
});

test("a recipe listed twice in the file is one recipe with the diets of both", () => {
  const read = readBackup(file([saved("Soup", { diets: ["vegan"] }), saved("Soup", { diets: ["nut-free"], warning: "nuts" })]));
  assert.equal(read.repeated, 1);
  assert.equal(read.items.length, 1);
  assert.deepEqual(read.items[0].diets, ["vegan", "nut-free"]);
  assert.equal(read.items[0].recipe.notes.length, 1);
});

test("adding keeps the saved copy, its servings and every warning of both", () => {
  const mine = saved("Soup", { diets: ["vegan"], warning: "butter", servings: 6, day: 3 });
  const result = importInto([mine, saved("Stew", { day: 1 })], [saved("Soup", { diets: ["nut-free"], warning: "nuts" }), saved("Cake", { day: 2 })], false);
  assert.deepEqual(titles(result.items), ["Soup", "Cake", "Stew"]); // newest first
  const [soup] = result.items;
  assert.equal(soup.servings, 6);
  assert.deepEqual(soup.diets, ["vegan", "nut-free"]);
  assert.deepEqual(soup.recipe.notes.map(({ text }) => text), ["butter", "nuts"]);
  assert.deepEqual([titles(result.added), result.removed], [["Cake"], []]);
});

test("replacing removes the others, but not a warning of a recipe in both", () => {
  const result = importInto([saved("Soup", { warning: "butter" }), saved("Stew")], [saved("Soup"), saved("Cake")], true);
  assert.deepEqual(titles(result.items).sort(), ["Cake", "Soup"]);
  assert.deepEqual(titles(result.removed), ["Stew"]);
  assert.equal(result.items.find((i) => i.recipe.title === "Soup")!.recipe.notes[0].text, "butter");
});

test("undo gives back what was there, for adding and for replacing", () => {
  const current = [saved("Soup", { diets: ["vegan"], day: 3 }), saved("Stew", { day: 1 })];
  for (const replace of [false, true]) {
    const result = importInto(current, [saved("Soup", { diets: ["nut-free"] }), saved("Cake")], replace);
    assert.deepEqual(undoImport(result.items, result), current, `replace: ${replace}`);
  }
});

test("every backup the app can write can be read, also a large one with many diets", () => {
  const many = Array.from({ length: 3000 }, (_, i) => saved(`Soup ${i}`));
  many[0].diets = Array.from({ length: 400 }, (_, i) => `diet ${i}`);
  assert.deepEqual(readBackup(backupText(many)), { items: many, repeated: 0, unreadable: 0 });
  assert.ok(BACKUP_LIMITS.bytes > 3 * 5 * 1024 * 1024, "a full localStorage of 3-byte characters fits");
});

test("undo leaves an imported recipe that was saved again by hand", () => {
  const result = importInto([], [saved("Soup"), saved("Cake")], false);
  const again = saved("Soup", { diets: ["nut allergy"], day: 5 });
  assert.deepEqual(undoImport([again, result.added[1]], result), [again]);
});

test("undo keeps what happened after the import", () => {
  const result = importInto([saved("Soup"), saved("Stew")], [saved("Soup", { diets: ["vegan"] }), saved("Cake")], true);
  const later = result.items.map((i) => (i.recipe.title === "Soup" ? { ...i, diets: [...i.diets, "nut-free"] } : i));
  const undone = undoImport([...later, saved("Pie"), saved("Stew", { diets: ["halal"] })], result);
  assert.deepEqual(titles(undone).sort(), ["Pie", "Soup", "Stew"]);
  assert.deepEqual(undone.find((i) => i.recipe.title === "Soup")!.diets, ["vegan", "nut-free"]);
  assert.deepEqual(undone.find((i) => i.recipe.title === "Stew")!.diets, ["halal"]);
});
