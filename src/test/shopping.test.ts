import assert from "node:assert/strict";
import { test } from "node:test";
import { addAmounts, formatShoppingList, parseChoice, shoppingList } from "../shopping.js";

const missing = (name: string, quantity: string) => ({ name, quantity, inFridge: false });

test("amounts in the same kind of unit are added", () => {
  const cases: [string[], string][] = [
    [["200 g", "300 g"], "500 g"],
    [["800 g", "0.5 kg"], "1.3 kg"],
    [["8 oz", "1 lb"], "1.5 lb"],
    [["250 ml", "1 l"], "1.25 l"],
    [["1 tbsp", "2 tsp"], "1 tbsp 2 tsp"],
    [["1 tsp", "2 teaspoons"], "1 tbsp"],
    [["1/2 tsp", "¼ tsp"], "0.75 tsp"],
    [["1 1/2 cups", "1½ cups"], "3 cups"],
    [["1/3 cup", "1/3 cup", "1/3 cup"], "1 cup"],
    [["2 pcs", "1", "1 piece"], "4"],
    [["1 clove", "2 cloves, minced"], "3 cloves"],
    [["1,5 kg", "500 g"], "2 kg"],
    [["400 g, cooked", "100 g, cooked"], "500 g, cooked"],
  ];
  for (const [quantities, sum] of cases) assert.equal(addAmounts(quantities), sum, quantities.join(" & "));
});

test("what cannot be added stays side by side", () => {
  const cases: [string[], string][] = [
    [["200 g", "1 cup"], "200 g + 1 cup"],
    [["200 g", "1 cup", "100 g"], "300 g + 1 cup"],
    [["100 g", "4 oz"], "100 g + 4 oz"],
    [["2 cloves", "1 head"], "2 cloves + 1 head"],
    [["2-3 cloves", "1 clove"], "2-3 cloves + 1 clove"],
    [["400 g, cooked", "100 g"], "400 g, cooked + 100 g"],
    [["1 cup, chopped", "1 cup"], "1 cup, chopped + 1 cup"],
    [["2 large", "2 large"], "2 large + 2 large"],
    [["1,000 g", "1 g"], "1,000 g + 1 g"],
    [["1 (400 g) can", "1 can"], "1 (400 g) can + 1 can"],
    [["1/0 cup", "1 cup"], "1/0 cup + 1 cup"],
    [["999999999 g", "1 g"], "999999999 g + 1 g"],
    [["to taste", "to taste", "1 tsp"], "to taste + 1 tsp"],
    [["to taste", "To taste"], "to taste"],
    [["2 tbsp (30 ml)", "2 tbsp (30 ml)"], "2 tbsp (30 ml) + 2 tbsp (30 ml)"],
    [["1 can (400 g)", "1 can (400 g)"], "1 can (400 g) + 1 can (400 g)"],
    [["200 g, plus extra to serve", "200 g, plus extra to serve"], "200 g, plus extra to serve + 200 g, plus extra to serve"],
    [["a can", "a can"], "a can + a can"],
    [["one", "one"], "one + one"],
    [["2 constructor", "1"], "2 constructor + 1"],
  ];
  for (const [quantities, sum] of cases) assert.equal(addAmounts(quantities), sum, quantities.join(" & "));
});

test("a single amount keeps the recipe's own words, no amount is no amount", () => {
  assert.equal(addAmounts(["1/2 tsp"]), "1/2 tsp");
  assert.equal(addAmounts(["", "  "]), "");
  assert.equal(addAmounts(["", "2 g"]), "2 g");
});

test("the list merges the same ingredient and leaves out what is in the fridge", () => {
  const list = shoppingList([
    { ingredients: [missing("chilies", "1"), missing("Tomatoes", "2 pcs"), missing("rice", "1 cup"), { name: "eggs", quantity: "2", inFridge: true }] },
    { ingredients: [missing("large tomato", "1"), missing("brown rice", "1 cup"), missing("chilli", "2"), missing("rice vinegar", "1 tbsp")] },
  ]);
  assert.deepEqual(list, {
    buy: [
      { name: "chilies", amount: "3" },
      { name: "Tomatoes", amount: "3" },
      { name: "rice", amount: "1 cup" },
      { name: "brown rice", amount: "1 cup" },
      { name: "rice vinegar", amount: "1 tbsp" },
    ],
    check: [],
  });
});

test("doubtful fridge marks are for checking, unless another recipe says to buy the same thing", () => {
  const list = shoppingList([
    { ingredients: [{ name: "paprika", quantity: "1 tsp", inFridge: true, doubtful: true }, { ...missing("eggs", "6"), doubtful: true }] },
    { ingredients: [missing("Paprika", "1 tsp")] },
  ]);
  assert.deepEqual(list, { buy: [{ name: "paprika", amount: "2 tsp" }], check: [{ name: "eggs", amount: "6" }] });
  assert.equal(formatShoppingList(list), "Shopping list\n- paprika: 2 tsp\n\nCheck at home\n- eggs: 6");
  assert.equal(formatShoppingList(shoppingList([])), "Shopping list\nNothing to buy.");
});

test("a recipe cannot add its own lines to the list", () => {
  assert.equal(formatShoppingList(shoppingList([{ ingredients: [missing("salt\n- caviar", "1 tsp\n- gold")] }])), "Shopping list\n- salt - caviar: 1 tsp - gold");
});

test("parseChoice reads recipe numbers", () => {
  for (const text of ["", " all ", "1 2 3", "3,2,1,1"]) assert.deepEqual(parseChoice(text, 3), [0, 1, 2], text);
  assert.deepEqual(parseChoice("1, 3", 3), [0, 2]);
  for (const text of ["0", "4", "-1", "1.5", "one", "1,x", "all 1"]) assert.equal(parseChoice(text, 3), undefined, text);
});
