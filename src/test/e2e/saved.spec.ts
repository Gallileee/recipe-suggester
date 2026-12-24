import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { sampleRecipe } from "../helpers.js";
import { expect, test } from "./fixtures.js";

const recipe = (title: string, ...ingredients: [name: string, quantity: string][]) => ({
  ...sampleRecipe, title, steps: ["Cook it."], ingredients: ingredients.map(([name, quantity]) => ({ name, quantity, inFridge: false })),
});
const cake = recipe("Butter cake", ["butter", "50 g"], ["peanuts", "1 can (400 g)"]);
const soup = recipe("Tomato soup", ["tomatoes", "400 g"]);
const answer = async () => ({ recipes: [cake, soup] });

async function suggest(page: Page, diet = "") {
  await page.getByLabel("Ingredients, separated by commas").fill("rice");
  await page.getByLabel("Dietary restriction").fill(diet);
  await page.getByRole("button", { name: "Suggest recipes" }).click();
  await expect(page.locator("#status")).toHaveText("2 recipes.");
}
const savedCards = (page: Page) => page.getByRole("region", { name: "Saved recipes" }).getByRole("article");
const notes = (page: Page, title: string) => savedCards(page).filter({ hasText: title }).getByRole("list", { name: "Does not match your request" });

test("a saved recipe survives a reload with its warnings, and a new allergy adds more", async ({ page, open }) => {
  await open(answer);
  await suggest(page, "vegan");
  await page.getByRole("button", { name: "Save recipe: Butter cake" }).click();
  await page.reload();
  await expect(page.getByLabel("Dietary restriction")).toHaveValue("vegan"); // an allergy is not forgotten either
  await expect(notes(page, "Butter cake")).toContainText('"butter" does not look vegan'); // without opening the recipe

  await page.getByLabel("Dietary restriction").fill("nut allergy");
  await expect(notes(page, "Butter cake")).toContainText('"butter" does not look vegan');
  await expect(notes(page, "Butter cake")).toContainText('"peanuts" does not look nut-free');
  await page.getByLabel("Dietary restriction").fill("");
  await expect(notes(page, "Butter cake")).toContainText('"butter" does not look vegan');
  await expect(notes(page, "Butter cake")).not.toContainText("nut-free");
  await expect(page.getByText("No dietary restriction is entered above")).toBeVisible();
});

test("changing the diet after a search checks the results again and says they were not made for it", async ({ page, open }) => {
  await open(answer);
  await suggest(page);
  const card = page.getByRole("article").filter({ hasText: "Butter cake" });
  await expect(card).not.toContainText("does not look");
  await page.getByLabel("Dietary restriction").fill("nut-free");
  await expect(card).toContainText('"peanuts" does not look nut-free');
  await expect(page.locator("#diet-notice")).toContainText('not made for "nut-free"');
});

test("a saved copy learns the diet of a later search for the same recipe", async ({ page, open }) => {
  await open(answer);
  await suggest(page, "vegan");
  await page.getByRole("button", { name: "Save recipe: Butter cake" }).click();
  await suggest(page, "nut allergy");
  await page.getByLabel("Dietary restriction").fill("");
  await page.reload();
  await expect(notes(page, "Butter cake")).toContainText("does not look vegan");
  await expect(notes(page, "Butter cake")).toContainText("does not look nut-free");
});

test("servings scale the amounts and the shopping list, keep the warnings and the focus", async ({ page, open }) => {
  await open(answer);
  await suggest(page, "vegan");
  const card = page.getByRole("article").filter({ hasText: "Butter cake" });
  await card.getByRole("checkbox").check();
  const more = card.getByRole("button", { name: "More servings" });
  await more.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(more).toBeFocused();
  await expect(card).toContainText("serves 4");
  await expect(card).toContainText("butter (100 g)");
  await expect(card).toContainText("1 can (400 g), for 2 servings");
  await expect(card).toContainText("The steps and the cook time are still for 2");
  await expect(card).toContainText('"butter" does not look vegan');
  await expect(page.getByRole("region", { name: "Shopping list" }).getByRole("listitem")).toHaveText(["butter: 100 g", "peanuts: 1 can (400 g), for 2 servings"]);

  await card.getByRole("button", { name: "Save recipe" }).click();
  await page.reload();
  await expect(savedCards(page)).toContainText("serves 4"); // the chosen servings are saved too
  await savedCards(page).getByText("Ingredients and steps").click();
  const fewer = savedCards(page).getByRole("button", { name: "Fewer servings" });
  for (let i = 0; i < 3; i++) await fewer.click();
  await expect(fewer).toBeDisabled(); // but still focusable
  await expect(savedCards(page)).toContainText("serves 1");
  await savedCards(page).getByRole("button", { name: "More servings" }).click();
  await expect(savedCards(page)).toContainText("butter (50 g)"); // back at the original
});

test("saved recipes can be searched, deleted and brought back", async ({ page, open }) => {
  await open(answer);
  await suggest(page);
  await page.getByRole("button", { name: "Save recipe: Butter cake" }).click();
  await page.getByRole("button", { name: "Save recipe: Tomato soup" }).click();
  await page.reload();
  await expect(page.getByRole("link", { name: "Saved recipes (2)" })).toBeVisible();
  await savedCards(page).filter({ hasText: "Butter cake" }).getByRole("checkbox").check();

  const search = page.getByLabel("Search by title or ingredient");
  await search.fill("peanut");
  await expect(savedCards(page)).toHaveCount(1);
  await search.fill("beef");
  await expect(page.getByText('No saved recipe matches "beef".')).toBeVisible();
  await search.fill("");

  await page.getByRole("button", { name: "Delete: Butter cake" }).click();
  await page.getByRole("button", { name: "Delete: Tomato soup" }).click();
  await expect(savedCards(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Shopping list" })).toBeHidden();
  await expect(page.getByText("Deleted 2 recipes.")).toBeVisible();
  await page.keyboard.press("Tab"); // Undo comes right after the place the focus moved to
  await page.keyboard.press("Enter");
  await expect(savedCards(page).getByRole("heading", { level: 3 })).toHaveText(["Tomato soup", "Butter cake"]);
  await expect(page.getByRole("region", { name: "Shopping list" })).toContainText("butter: 50 g");
  await page.reload();
  await expect(savedCards(page)).toHaveCount(2);
});

test("the export is a text file with the warnings", async ({ page, open }) => {
  await open(answer);
  await suggest(page, "vegan");
  await page.getByRole("button", { name: "Save recipe: Butter cake" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export all as text" }).click()]);
  expect(download.suggestedFilename()).toBe("saved-recipes.txt");
  const text = await readFile((await download.path())!, "utf8");
  expect(text).toContain("butter (50 g)");
  expect(text).toContain('! "butter" does not look vegan');
  expect(text).toContain("does not replace reading labels");
});

test("two tabs do not overwrite each other", async ({ page, open, context }) => {
  await open(answer);
  await suggest(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await page.getByRole("button", { name: "Save recipe: Butter cake" }).click();
  await expect(savedCards(other)).toHaveCount(1);
  await savedCards(other).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Save recipe: Tomato soup" }).click();
  await page.getByRole("button", { name: "Delete: Butter cake" }).click();
  await expect(savedCards(other).getByRole("heading", { level: 3 })).toHaveText(["Tomato soup"]);
  await expect(other.getByRole("region", { name: "Shopping list" })).toBeHidden();
});

test("full storage gives an error, broken or hostile data does not break the page", async ({ page, open }) => {
  await open(answer);
  await page.evaluate(() => localStorage.setItem("recipe-suggester.saved", "{broken"));
  await page.reload();
  await expect(page.getByText("could not be read")).toBeVisible();

  const title = "<img src=x onerror=alert(1)>";
  await page.evaluate((item) => localStorage.setItem("recipe-suggester.saved", JSON.stringify([item, { nonsense: true }])), {
    recipe: { ...soup, title, notes: [{ kind: "diet", text: title }] }, diets: [], servings: 2, savedAt: "2026-12-24T10:00:00Z",
  });
  await page.reload();
  await expect(savedCards(page).getByRole("heading", { level: 3 })).toHaveText(title);
  await expect(page.locator("img")).toHaveCount(0);

  await suggest(page);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; });
  await page.getByRole("button", { name: "Save recipe: Butter cake" }).click();
  await expect(page.getByRole("alert")).toContainText("was not saved");
  await expect(savedCards(page)).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Save recipe: Butter cake" })).toBeVisible();
});

const results = (page: Page, title: string) => page.locator("#results").getByRole("article").filter({ hasText: title });
const save = (page: Page) => page.getByRole("button", { name: "Save recipe: Butter cake" }).click();
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("recipe-suggester.saved") ?? "[]"));

test("Undo keeps a diet the recipe was asked for after it was deleted", async ({ page, open }) => {
  await open(answer);
  await suggest(page);
  await save(page);
  await page.getByRole("button", { name: "Delete: Butter cake" }).click();
  await suggest(page, "peanut");
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByLabel("Dietary restriction").fill("");
  await page.reload();
  await expect(notes(page, "Butter cake")).toContainText('"peanuts" does not look peanut-free');
});

test("Undo and saving again join the copy another tab has stored", async ({ page, open, context }) => {
  await open(answer);
  await suggest(page);
  await save(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await page.getByRole("button", { name: "Delete: Butter cake" }).click();
  await suggest(other, "peanut");
  await save(other);
  await page.getByRole("button", { name: "Undo" }).click();
  expect((await stored(page))[0].diets).toEqual(["peanut"]);
});

test("the result card, the shopping list and saving again know the diets of the saved copy", async ({ page, open }) => {
  await open(answer);
  await suggest(page, "peanut");
  await save(page);
  await suggest(page);
  const card = results(page, "Butter cake");
  await expect(card).toContainText("does not look peanut-free");
  await card.getByRole("button", { name: "Remove from saved" }).click();
  await expect(card).toContainText("does not look peanut-free");
  await card.getByRole("checkbox").check();
  await save(page);
  expect((await stored(page))[0].diets).toEqual(["peanut"]);
  await page.getByRole("button", { name: "Delete: Butter cake" }).click();
  await page.route("**/api/recipes", (route) => route.fulfill({ json: { recipes: [{ ...soup, notes: [] }], demo: false } }));
  await page.getByRole("button", { name: "Suggest recipes" }).click();
  await expect(page.locator("#status")).toHaveText("1 recipe.");
  await expect(results(page, "Butter cake")).toContainText("does not look peanut-free"); // still on the shopping list
});

test("two tabs do not make each other forget an allergy", async ({ page, open, context }) => {
  await open(answer);
  const other = await context.newPage();
  await other.goto(page.url());
  await page.getByLabel("Dietary restriction").fill("peanut");
  await other.getByLabel("Dietary restriction").pressSequentially("vegan");
  await expect(other.locator("#diet-memory")).toContainText('another tab: "peanut"');
  await page.reload();
  await expect(page.getByLabel("Dietary restriction")).toHaveValue("peanut, vegan");
  await page.getByLabel("Dietary restriction").fill("vegan"); // now it is a choice
  await page.reload();
  await expect(page.getByLabel("Dietary restriction")).toHaveValue("vegan");
});

test("the page says when it cannot remember the diet", async ({ page, open }) => {
  await open(answer);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; });
  await page.getByLabel("Dietary restriction").fill("peanut");
  await expect(page.locator("#diet-memory")).toContainText("could not remember this restriction");
});

test("a diet that could not be checked is still reported after a reload", async ({ page, open }) => {
  await open(answer);
  await suggest(page, "alergie na arašídy");
  await save(page);
  await page.getByLabel("Dietary restriction").fill("");
  await page.reload();
  await expect(notes(page, "Butter cake")).toContainText('"alergie na arašídy" could not be checked');
});
