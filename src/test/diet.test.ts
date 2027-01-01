import assert from "node:assert/strict";
import { test } from "node:test";
import { dietNotice, dietWarnings, findDietConflicts, uncheckedDiets } from "../diet.js";

const found = (diet: string, ...names: string[]) => findDietConflicts(diet, names).map((c) => c.ingredient);
const all = (diet: string, ...names: string[]) => assert.deepEqual([...new Set(found(diet, ...names))], names, diet);
const none = (diet: string, ...names: string[]) => assert.deepEqual(found(diet, ...names), [], diet);

test("an exception covers only its own words, not the rest of the name", () => {
  all("vegan", "walnut cream cheese", "bean and cheese burrito", "almond milk chocolate", "vegan cheese and ham", "coconut milk with butter",
    "peanut butter cups with milk", "non-vegan cheese", "half and half", "mac & cheese");
  all("gluten-free", "rice and wheat pasta", "gluten-free oats and barley", "rice flour, wheat flour");
  all("vegetarian", "veggie beef soup", "goat cheese and bacon");
});

test("less common names of the 14 EU allergens are known", () => {
  all("gluten-free", "soya sauce", "panko", "spelt", "wholewheat flour", "flatbread", "couscous", "seitan", "farro", "pearl barley", "beer");
  all("shellfish allergy", "crayfish", "scampi", "langoustines", "king prawns", "squid", "calamari", "octopus", "mussels");
  all("fish allergy", "sea bass", "anchovies", "Worcestershire sauce", "monkfish", "fish sauce");
  all("nut allergy", "groundnuts", "peanuts", "brazil nuts", "marzipan", "cashew butter", "satay sauce", "peanutbutter");
  all("peanut allergy", "groundnut oil", "mixed nuts");
  all("dairy-free", "brie", "crème fraîche", "Gruyère", "ghee", "whey powder", "milk chocolate", "buttermilk");
  all("egg allergy", "aioli", "mayonnaise", "meringue", "egg noodles");
  all("soy allergy", "tofu", "miso paste", "edamame", "soy sauce", "soya milk");
  all("celery allergy", "celeriac");
  all("mustard allergy", "Dijon mustard");
  all("sesame allergy", "tahini", "hummus");
  all("no sulphites", "white wine");
  all("lupin allergy", "lupin flour");
});

test("names that only sound like a conflict cause no false alarm", () => {
  none("vegan", "beef tomatoes", "lamb's lettuce", "lambs lettuce", "apple butter", "pea milk", "butter beans", "cocoa butter", "cream of tartar",
    "kidney beans", "vegan butter", "butter (vegan)", "dairy-free, egg-free vegan mayonnaise", "coconut yoghurt", "oyster mushrooms", "eggplant");
  none("gluten-free", "rice flour", "brown rice pasta", "buckwheat flour", "rice noodles", "soy sauce (gluten-free)", "red lentil pasta", "spaghetti squash", "corn tortillas");
  none("nut allergy", "coconut milk", "nutmeg", "butternut squash", "water chestnuts", "doughnuts", "donuts");
  none("vegetarian", "goat's cheese", "quail eggs", "vegetarian sausages");
});

test("a product that is often but not always a problem is only possible", () => {
  const conflicts = findDietConflicts("nut-free, gluten-free", ["pesto", "oats", "peanuts"]);
  assert.deepEqual(conflicts.map((c) => [c.ingredient, c.sure]), [["pesto", false], ["oats", false], ["peanuts", true]]);
});

test("common wording keeps the check on", () => {
  for (const diet of ["severe nut allergy (coconut is ok)", "nuts are not ok", "I eat no nuts", "allergic to milk and nuts", "nuts aren't ok", "nut free, dairy is fine",
    "everything except nuts is ok", "anything but nuts is fine", "nutfree", "nuts not allowed", "nut allergy ok"]) {
    assert.deepEqual(found(diet, "peanuts"), ["peanuts"], diet);
  }
  for (const diet of ["I eat gluten free", "gluten-free and dairy is fine", "Coeliac disease"]) assert.deepEqual(found(diet, "bread"), ["bread"], diet);
  assert.deepEqual(found("vegetarian (eggs ok)", "eggs", "bacon"), ["bacon"]);
  assert.deepEqual(found("gluten-free and dairy is fine", "butter"), []);
  assert.deepEqual(found("egg allergy, eggs ok", "eggs"), ["eggs"]); // contradictory, so check
  assert.deepEqual(found("non-vegetarian", "bacon"), []);
});

test("the notice says which parts were checked and which were not", () => {
  const notice = (diet: string) => dietNotice(diet)!;
  assert.match(notice("nut-free, garlic allergy"), /only: nut-free\. Not checked at all: "garlic"\./);
  assert.match(notice("nut-free, sesame allergy"), /only: nut-free, sesame-free\. No warning/);
  assert.match(notice("severe nut allergy (coconut is ok)"), /only: nut-free\. No separate check for what you said is fine: "coconut"\./);
  assert.match(notice("I eat gluten free"), /only: gluten-free\. No warning/);
  assert.match(notice("vegan, low FODMAP"), /only: vegan\. Not checked at all: "low FODMAP"/);
  assert.match(notice("keto"), /^Nothing was checked: this app has no list for "keto"\./);
  assert.match(notice("bez lepku"), /^Nothing was checked: this app has no list for "bez lepku"\./);
  assert.match(notice("I can't have dairy"), /only: dairy-free\. No warning/);
  for (const diet of ["vegan", "keto", "nuts ok"]) assert.match(notice(diet), /does not replace reading labels/);
  for (const diet of ["vegan", "nut-free, garlic allergy"]) assert.match(notice(diet), /No warning does not mean a recipe is safe/);
});

test("more names of allergens and of animal products are known", () => {
  all("egg allergy", "yolks", "yolk", "albumen", "lemon curd", "ladyfingers");
  all("fish allergy", "nam pla", "nuoc mam", "basa", "barramundi", "branzino", "lox", "whiting");
  all("shellfish allergy", "belacan", "XO sauce");
  all("nut allergy", "filberts", "orgeat syrup", "baklava", "macarons", "romesco", "dukkah");
  all("peanut allergy", "arachis oil", "massaman curry paste", "trail mix");
  all("gluten-free", "gluten", "vital gluten", "roux", "pie crust", "stuffing", "roti", "chapatis", "bucatini", "pappardelle", "scones", "digestives");
  all("dairy-free", "asiago", "havarti", "fontina", "taleggio", "comté", "ganache", "white sauce", "caramel");
  all("vegetarian", "parmesan", "Gruyère", "pecorino romano", "parmigiano reggiano", "gelatin", "jello", "Jell-O", "poultry", "sirloin");
  none("gluten-free", "gluten-free pie crust");
  none("vegetarian", "vegetarian parmesan", "vegan parmesan", "cheddar");
});

const plain = { title: "Rice bowl", ingredients: [{ name: "rice" }], steps: ["Boil the rice."] };

test("the title and the steps are checked as well, once per diet", () => {
  assert.deepEqual(dietWarnings("nut allergy", { ...plain, title: "Peanut rice" }), ['The title mentions "peanut", so it may not be nut-free.']);
  assert.deepEqual(dietWarnings("dairy-free", { ...plain, steps: ["Boil the rice.", "Melt the butter. Stir in the cream and butter."] }),
    ['The steps mention "butter", "cream", so it may not be dairy-free.']);
  assert.deepEqual(dietWarnings("nut allergy", { ...plain, steps: ["Scatter roasted peanuts, almonds and pesto on top."] }).length, 1);
  assert.deepEqual(dietWarnings("vegan", plain), []);
});

test("the steps repeating a listed ingredient add nothing", () => {
  const recipe = (name: string, step: string) => ({ ...plain, ingredients: [{ name }], steps: [step] });
  assert.deepEqual(dietWarnings("vegan", recipe("butter", "Melt the butter.")), ['"butter" does not look vegan.']);
  assert.deepEqual(dietWarnings("vegan", recipe("vegan butter", "Melt the butter.")), []);
  assert.deepEqual(dietWarnings("vegan", recipe("almond milk", "Warm the almond milk for 2 minutes, then add the milk.")), []);
  assert.deepEqual(dietWarnings("gluten-free", recipe("cumin", "Toast the cumin until fragrant, then toast it again.")), []);
  assert.equal(dietWarnings("gluten-free", recipe("cumin", "Serve on toast.")).length, 1);
  assert.equal(dietWarnings("dairy-free", recipe("rice", "Use dairy-free yogurt, then add butter.")).length, 1);
});

test("what cannot be checked is named", () => {
  assert.deepEqual(uncheckedDiets("alergie na arašídy"), ["alergie na arašídy"]);
  assert.deepEqual(uncheckedDiets("nut-free, garlic allergy"), ["garlic"]);
  assert.deepEqual(uncheckedDiets("vegan"), []);
  assert.deepEqual(uncheckedDiets(""), []);
});

test("a plural does not hide a conflict, and never lifts a warning", () => {
  all("egg-free", "quiches");
  all("gluten-free", "brioches", "cookies");
  all("dairy-free", "ganaches");
  all("fish-free", "roes");
  all("shellfish allergy", "octopuses");
  all("vegetarian", "geese");
  all("vegetarian", "Parmesan veggies"); // vegetables, not "veggie parmesan"
  assert.deepEqual(dietWarnings("gluten-free", { ...plain, title: "Cookies" }), ['The title mentions "cookie", so it may not be gluten-free.']);
});
