import type { Page } from "@playwright/test";
import { sampleRecipe } from "../helpers.js";
import { expect, test } from "./fixtures.js";

const recipe = (title: string, ...ingredients: [name: string, quantity: string, inFridge?: boolean][]) => ({
  ...sampleRecipe, title, ingredients: ingredients.map(([name, quantity, inFridge = false]) => ({ name, quantity, inFridge })),
});
const recipes = [
  recipe("Soup", ["onion", "1 pc"], ["stock", "500 ml"], ["paprika", "1 tsp", true]),
  recipe("Pie", ["onions", "2 pcs"], ["stock", "1 cup"]),
  recipe("Eggs", ["eggs", "2", true]),
];

async function suggest(page: Page) {
  await page.getByLabel("Ingredients, separated by commas").fill("eggs");
  await page.getByRole("button", { name: "Suggest recipes" }).click();
  await expect(page.getByRole("article")).toHaveCount(3);
}

test("choosing recipes builds one list, which can be copied", async ({ page, open }) => {
  await open(async () => ({ recipes }));
  const list = page.getByRole("region", { name: "Shopping list" });
  await expect(list).toBeHidden();
  await suggest(page);
  await expect(list).toContainText("Choose at least one recipe");
  await expect(list.getByRole("button", { name: "Copy" })).toBeHidden();

  await page.getByLabel("Add to the shopping list: Soup").check();
  await page.getByLabel("Add to the shopping list: Pie").check();
  await expect(list.getByRole("listitem")).toHaveText(["onion: 3", "stock: 500 ml + 1 cup", "paprika: 1 tsp"]);
  await expect(list.getByRole("heading", { name: "Check at home" })).toBeVisible();

  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { document.title = text; } } });
  });
  await list.getByRole("button", { name: "Copy" }).click();
  await expect(list.getByRole("status")).toHaveText("Copied.");
  expect(await page.evaluate(() => document.title)).toContain("onion: 3");

  await page.getByLabel("Add to the shopping list: Soup").uncheck();
  await expect(list.getByRole("listitem")).toHaveText(["onions: 2 pcs", "stock: 1 cup"]);
  await expect(list.getByRole("status")).toHaveText(""); // the copy is out of date now
  await page.getByLabel("Add to the shopping list: Pie").uncheck();
  await page.getByLabel("Add to the shopping list: Eggs").check();
  await expect(list).toContainText("Nothing to buy");

});

test("a new search keeps the recipes on the shopping list, a cancelled one keeps everything", async ({ page, open }) => {
  let answer: () => Promise<unknown> = async () => ({ recipes });
  await open(() => answer());
  await suggest(page);
  await page.getByLabel("Add to the shopping list: Pie").check();
  const list = page.getByRole("region", { name: "Shopping list" });
  const cards = page.getByRole("article");

  answer = () => new Promise(() => {});
  await page.getByRole("button", { name: "Suggest recipes" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator("#status")).toContainText("previous search");
  await expect(cards).toHaveCount(3);
  await expect(list.getByRole("listitem")).toHaveText(["onions: 2 pcs", "stock: 1 cup"]);

  answer = async () => ({ recipes: [recipe("Curry", ["stock", "1 cup"])] });
  await page.getByRole("button", { name: "Suggest recipes" }).click();
  await expect(cards.getByRole("heading", { level: 2 })).toHaveText(["Curry", "Pie"]);
  await expect(page.getByText("checked against that request, not this one")).toBeVisible();
  await page.getByLabel("Add to the shopping list: Curry").check();
  await expect(list.getByRole("listitem")).toHaveText(["stock: 2 cups", "onions: 2 pcs"]);
  await page.getByLabel("Add to the shopping list: Pie").uncheck();
  await expect(list.getByRole("listitem")).toHaveText(["stock: 1 cup"]);
});

test("a chosen recipe that comes back in a new search is not listed twice", async ({ page, open }) => {
  await open(async () => ({ recipes }));
  await suggest(page);
  await page.getByLabel("Add to the shopping list: Pie").check();
  await page.getByLabel("Servings", { exact: true }).fill("4"); // same recipes, now with a note
  await page.getByRole("button", { name: "Suggest recipes" }).click();
  await expect(page.getByText("Written for 2 servings, not 4").first()).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(3);
  await expect(page.getByLabel("Add to the shopping list: Pie")).toBeChecked();
  await expect(page.getByRole("region", { name: "Shopping list" }).getByRole("listitem")).toHaveText(["onions: 2 pcs", "stock: 1 cup"]);
});

test("without clipboard access the list is selected for copying by hand", async ({ page, open }) => {
  await open(async () => ({ recipes }));
  await suggest(page);
  await page.getByLabel("Add to the shopping list: Pie").check();
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined }));
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.getByRole("region", { name: "Shopping list" }).getByRole("status")).toContainText("Press Ctrl+C");
  expect(await page.evaluate(() => String(getSelection()))).toContain("onions: 2 pcs");
});

test("Print prints the list only", async ({ page, open }) => {
  await open(async () => ({ recipes }));
  await suggest(page);
  await page.getByLabel("Add to the shopping list: Pie").check();
  await page.evaluate(() => { window.print = () => { document.title = "printed"; }; });
  await page.getByRole("button", { name: "Print" }).click();
  await expect(page).toHaveTitle("printed");
  await page.emulateMedia({ media: "print" });
  await expect(page.getByText("onions: 2 pcs")).toBeVisible();
  await expect(page.getByRole("article").first()).toBeHidden();
  await expect(page.locator("#form")).toBeHidden();
  await expect(page.locator("#copy")).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.getByRole("article").first()).toBeVisible(); // the browser's own print still prints the page
});
