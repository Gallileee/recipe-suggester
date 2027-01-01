import assert from "node:assert/strict";
import { test } from "node:test";
import { ingredientKey, isListed } from "../ingredients.js";

const pairs = (text: string) => text.split(",").map((pair) => pair.trim().split("/"));

test("one and many of the same food have the same key", () => {
  const same = pairs(
    "cookie/cookies, brownie/brownies, smoothie/smoothies, pie/pies, potpie/potpies, brie/bries, berry/berries, cherry/cherries, anchovy/anchovies, " +
      "chilli/chillies, tomato/tomatoes, mango/mangoes, mango/mangos, roe/roes, sloe/sloes, leaf/leaves, loaf/loaves, meatloaf/meatloaves, half/halves, " +
      "calf/calves, olive/olives, chive/chives, clove/cloves, endive/endives, peach/peaches, radish/radishes, sandwich/sandwiches, quiche/quiches, " +
      "brioche/brioches, ganache/ganaches, box/boxes, glass/glasses, mousse/mousses, cheese/cheeses, sauce/sauces, glaze/glazes, octopus/octopuses, " +
      "citrus/citruses, goose/geese, tofu/tofus, Chocolate chip cookie/chocolate chip cookies",
  );
  for (const [one, many] of same) assert.equal(ingredientKey(many), ingredientKey(one), `${one} / ${many}`);
});

test("a food that ends in s matches itself and nothing shorter or similar", () => {
  for (const name of ["asparagus", "hummus", "couscous", "molasses", "swiss", "bass", "watercress", "citrus", "octopus", "haggis"]) {
    assert.equal(isListed(name, [name.toUpperCase()]), true, name);
  }
  const different = pairs(
    "hummus/hum, molasses/mole, molasses/mola, swiss/swede, couscous/cous, bass/basil, asparagus/asparagine, pie/pea, pies/peas, pies/pierogi, roe/rose, " +
      "roes/rolls, sloes/slaw, brie/berries, brie/brine, cookies/cooking oil, loaves/leaves, loaves/cloves, halves/halva, calves/chives, mousse/moose, " +
      "mousse/mussels, glaze/glass, quiche/quince, currants/curry, oats/goat, chives/olives, peas/peaches, pears/pearl barley, geese/cheese, cookies/brownies",
  );
  for (const [a, b] of different) {
    assert.equal(isListed(a, [b]), false, `${a} / ${b}`);
    assert.equal(isListed(b, [a]), false, `${b} / ${a}`);
  }
});
