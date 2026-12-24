import assert from "node:assert/strict";
import { test } from "node:test";
import { checkRecipe } from "../check.js";
import { exportText, matches, readSaved, recheck, recipeKey, SAVED_KEY, updateSaved, type SavedRecipe } from "../saved.js";
import { sampleRecipe } from "./helpers.js";

function fakeStorage(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[SAVED_KEY, initial]]);
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
}

const checked = (dietary: string, ...names: string[]) =>
  checkRecipe({ ...sampleRecipe, ingredients: names.map((name) => ({ name, quantity: "100 g", inFridge: false })) }, { ingredients: ["rice"], constraints: { dietary } }).recipe;
const saved = (dietary: string, ...names: string[]): SavedRecipe => ({
  recipe: checked(dietary, ...names), diets: dietary ? [dietary] : [], servings: 2, savedAt: "2026-12-24T10:00:00.000Z",
});
const dietNotes = (recipe: { notes: { kind: string; text: string }[] }) => recipe.notes.filter((n) => n.kind === "diet").map((n) => n.text);

test("a new allergy adds warnings, and emptying the field keeps the old ones", () => {
  const { recipe, diets } = saved("vegan", "butter", "peanuts");
  const old = dietNotes(recipe);
  assert.equal(old.length, 1);
  assert.deepEqual(dietNotes(recheck(recipe, [...diets, "nut allergy"])), [...old, '"peanuts" does not look nut-free.']);
  assert.deepEqual(dietNotes(recheck(recipe, [...diets, ""])), old);
  assert.deepEqual(dietNotes(recheck(recipe, ["vegan", "vegan"])), old); // said once
  assert.equal(recipe.notes.length, old.length, "the stored recipe is unchanged");
});

test("a stored warning stays even if the list of foods no longer has it", () => {
  const { recipe } = saved("", "mystery sauce");
  const warned = { ...recipe, notes: [{ kind: "diet" as const, text: "old warning" }] };
  assert.deepEqual(dietNotes(recheck(warned, ["vegan"])), ["old warning"]);
});

test("a diet stored with the recipe is checked again even if its warning was lost", () => {
  const item = saved("", "butter");
  assert.equal(dietNotes(recheck(item.recipe, ["dairy-free"])).length, 1);
});

test("saved recipes survive a round trip, and each change starts from what is stored now", () => {
  const storage = fakeStorage();
  const [a, b] = [saved("vegan", "butter"), saved("", "rice")];
  updateSaved(storage, () => [a]);
  updateSaved(storage, (items) => [...items, b]); // as another tab would
  assert.deepEqual(readSaved(storage).items, [a, b]);
  assert.notEqual(recipeKey(a.recipe), recipeKey(b.recipe));
});

test("what cannot be read is reported and kept, never overwritten", () => {
  const good = saved("", "rice");
  const bad = [
    null, 5, "text", {}, { ...good, diets: "vegan" }, { ...good, recipe: { ...good.recipe, notes: undefined } },
    { ...good, recipe: { ...good.recipe, notes: [{ kind: "diet" }] } }, { ...good, recipe: { ...good.recipe, ingredients: [{ name: 1 }] } }, { ...good, servings: 0 },
  ];
  const storage = fakeStorage(JSON.stringify([...bad, good]));
  const read = readSaved(storage);
  assert.deepEqual(read.items, [good]);
  assert.equal(read.unreadable, bad.length);
  updateSaved(storage, () => []);
  assert.deepEqual(JSON.parse(storage.data.get(SAVED_KEY)!), JSON.parse(JSON.stringify(bad)));

  for (const text of ["{not json", '{"a":1}']) {
    const broken = fakeStorage(text);
    assert.deepEqual(readSaved(broken), { items: [], unreadable: 1 });
    updateSaved(broken, () => [good]);
    assert.deepEqual(readSaved(broken).items, [good]);
    assert.ok([...broken.data.values()].includes(text), "the broken text is still there");
  }
});

test("search looks at the title and the ingredients, all words, without plurals and accents", () => {
  const item = saved("", "Jalapeños", "cherry tomatoes");
  for (const query of ["", "egg", "fried egg", "TOMATO", "tomatoes", "jalapeno", "cher", "rice jalap"]) assert.ok(matches(item, query), query);
  for (const query of ["beef", "egg beef"]) assert.ok(!matches(item, query), query);
});

test("the export has scaled amounts, all warnings and the limits of the check", () => {
  const text = exportText([{ ...saved("vegan", "butter", "peanuts"), servings: 4 }], "nut allergy");
  assert.match(text, /butter \(200 g\)/);
  assert.match(text, /! "butter" does not look vegan/);
  assert.match(text, /! "peanuts" does not look nut-free/);
  assert.match(text, /Servings: 4/);
  assert.match(text, /steps and the cook time are still for 2/);
  assert.match(text, /does not replace reading labels/);
  assert.match(exportText([saved("", "rice")], ""), /does not replace reading labels/);
});
