import assert from "node:assert/strict";
import { test } from "node:test";
import type { CheckedRecipe } from "../check.js";
import { scaleQuantity, scaleRecipe } from "../scale.js";
import { parseAmount, shoppingList } from "../shopping.js";
import { sampleRecipe } from "./helpers.js";

test("amounts are scaled in a unit that suits the new size, and keep their note", () => {
  const cases: [string, number, string][] = [
    ["200 g", 2, "400 g"], ["500 g", 3, "1.5 kg"], ["1 kg", 0.25, "250 g"], ["100 g", 1 / 3, "33 g"], ["5 g", 0.5, "2.5 g"],
    ["50 g, grated", 2, "100 g, grated"], ["400 g (cooked)", 0.5, "200 g (cooked)"], ["2 pcs", 1.5, "3 pcs"], ["2 pcs", 0.5, "1 pc"],
    ["3", 2, "6"], ["0.125 kg", 2, "250 g"], ["1½ cups", 2, "3 cups"], ["1/2 cup", 3, "1.5 cups"], ["2 cloves", 0.5, "1 clove"], ["1 tbsp", 0.5, "1.5 tsp"],
    ["1 tbsp", 1.5, "1.5 tbsp"], ["1 tsp", 4, "4 tsp"], ["1 tsp", 3, "1 tbsp"], ["2 large", 2, "4 large"], ["8 oz", 4, "2 lb"],
    ["to taste", 5, "to taste"], ["As needed", 2, "As needed"],
  ];
  for (const [text, factor, expected] of cases) assert.equal(scaleQuantity(text, factor), expected, `${text} x ${factor}`);
});

test("an amount that is not fully understood is not guessed", () => {
  for (const text of ["2-3 cloves", "1 can (400 g)", "a handful", "1 per person", "1,000 g", "1.500 g", "12.000 ml", "500 ml + 1 cup", "2 cm piece", "", "1/8 tsp plus extra"]) {
    assert.equal(scaleQuantity(text, 2), undefined, text);
  }
  assert.equal(scaleQuantity("1/8 tsp", 1 / 50), undefined); // would round to 0
});

test("a scaled amount can be read again, so the shopping list can add it", () => {
  for (const text of ["200 g", "1 tbsp", "1 tsp", "3 cups", "2 pcs", "1 pinch", "750 ml", "3 oz"]) {
    for (let servings = 1; servings <= 50; servings++) {
      const scaled = scaleQuantity(text, servings / 2);
      assert.ok(scaled && parseAmount(scaled), `${text} for ${servings}: ${scaled}`);
      const exact = parseAmount(text)!.value * (servings / 2);
      assert.ok(Math.abs(parseAmount(scaled)!.value - exact) <= Math.max(0.05 * exact, 0.02), `${text} for ${servings}: ${scaled}`);
    }
  }
});

const recipe: CheckedRecipe = {
  ...sampleRecipe,
  ingredients: [{ name: "butter", quantity: "50 g", inFridge: false }, { name: "tomatoes", quantity: "1 can (400 g)", inFridge: false }],
  notes: [
    { kind: "time", text: "too long" }, { kind: "servings", text: "Written for 2 servings, not 4." },
    { kind: "diet", text: '"butter" does not look vegan.' }, { kind: "fridge", text: "check" },
  ],
};

test("scaling keeps every warning except the one it settles, and never changes the original", () => {
  const before = structuredClone(recipe);
  const scaled = scaleRecipe(recipe, 4);
  assert.equal(scaled.servings, 4);
  assert.deepEqual(scaled.notes.map((n) => n.kind), ["time", "diet", "fridge"]);
  assert.deepEqual(scaled.ingredients.map((i) => i.name), ["butter", "tomatoes"]);
  assert.deepEqual(shoppingList([scaled]).buy.map((i) => i.amount), ["100 g", "1 can (400 g), for 2 servings"]);
  assert.deepEqual(recipe, before);
  assert.equal(scaleRecipe(recipe, 2), recipe);
});

test("a recipe with an impossible number of servings is left alone", () => {
  for (const servings of [0, -2, 51]) assert.equal(scaleRecipe({ ...recipe, servings }, 4).servings, servings);
  for (const target of [0, -1, 1.5, NaN, 51]) assert.equal(scaleRecipe(recipe, target), recipe);
});
