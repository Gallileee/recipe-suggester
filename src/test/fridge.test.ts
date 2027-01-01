import assert from "node:assert/strict";
import { test } from "node:test";
import type { CheckedRecipe } from "../check.js";
import { countFridge, leastMissingFirst, markFridge } from "../fridge.js";
import { shoppingList } from "../shopping.js";
import { sampleRecipe } from "./helpers.js";

const recipe: CheckedRecipe = {
  ...sampleRecipe,
  ingredients: [
    { name: "large eggs", quantity: "2", inFridge: false },
    { name: "cooked rice", quantity: "200 g", inFridge: false },
    { name: "rice vinegar", quantity: "1 tbsp", inFridge: true, doubtful: true },
  ],
  notes: [{ kind: "fridge", text: "old marks" }, { kind: "diet", text: '"eggs" does not look vegan.' }],
};

test("the same name is there, a similar one is to check, and having rice is not having rice vinegar", () => {
  const marked = markFridge(recipe, ["Egg", "rice"]);
  assert.deepEqual(marked.ingredients, [
    { name: "large eggs", quantity: "2", inFridge: true },
    { name: "cooked rice", quantity: "200 g", inFridge: true, doubtful: true },
    { name: "rice vinegar", quantity: "1 tbsp", inFridge: false },
  ]);
  assert.deepEqual(countFridge(marked), { missing: 1, doubtful: 1 });
  assert.deepEqual(shoppingList([marked]), { buy: [{ name: "rice vinegar", amount: "1 tbsp" }], check: [{ name: "cooked rice", amount: "200 g" }] });
});

test("notes about the old marks go, a diet warning never does, and the recipe itself is unchanged", () => {
  const copy = structuredClone(recipe);
  assert.deepEqual(markFridge(recipe, ["rice"]).notes, [recipe.notes[1]]);
  assert.deepEqual(recipe, copy);
});

test("the recipe that misses least comes first, then the one with fewer doubts", () => {
  const counts = [{ missing: 2, doubtful: 0 }, { missing: 0, doubtful: 3 }, { missing: 0, doubtful: 1 }];
  assert.deepEqual(counts.sort(leastMissingFirst), [{ missing: 0, doubtful: 1 }, { missing: 0, doubtful: 3 }, { missing: 2, doubtful: 0 }]);
});

test("one cookie at home is the cookies in the recipe, and cookie dough is only similar", () => {
  const baked = { ...recipe, ingredients: ["cookies", "brie", "cherry pies", "cookie dough"].map((name) => ({ name, quantity: "1", inFridge: false })) };
  const marks = markFridge(baked, ["Cookie", "berries", "cherry pie"]).ingredients.map(({ inFridge, doubtful }) => (doubtful ? "check" : inFridge));
  assert.deepEqual(marks, [true, false, true, "check"]);
});
