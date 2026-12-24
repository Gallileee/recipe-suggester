import { sampleRecipe } from "../helpers.js";
import { expect, test } from "./fixtures.js";

test("a recipe that breaks the rules is shown with notes, a good one without", async ({ page, open }) => {
  const good = { ...sampleRecipe, title: "Fried rice", steps: ["Cook it."], ingredients: [sampleRecipe.ingredients[1]] };
  const title = "<img src=x onerror=alert(1)>";
  const wrong = {
    ...good, title, estimatedCookTimeMinutes: 90,
    ingredients: [{ name: "butter", quantity: "50 g", inFridge: true }],
  };
  let calls = 0;
  await open(async () => { calls++; return { recipes: [good, wrong] }; });
  await page.getByLabel("Ingredients, separated by commas").fill("rice");
  await page.getByLabel("Dietary restriction").fill("vegan");
  await page.getByLabel("Max cook time").fill("30");
  await page.getByRole("button", { name: "Suggest recipes" }).click();

  const cards = page.getByRole("article");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0).getByRole("list", { name: "Does not match your request" })).toHaveCount(0);
  const notes = cards.nth(1).getByRole("list", { name: "Does not match your request" }).getByRole("listitem");
  await expect(notes).toHaveText([/about 90 min, over your limit of 30/, /"butter" does not look vegan/, /not on your list.*"butter"/]);
  await expect(cards.nth(1).getByRole("heading", { level: 2 })).toHaveText(title); // text, not an image
  await expect(page.locator("#diet-notice")).toContainText("does not replace reading labels");
  expect(calls).toBe(2);
});

test("the form says what the diet check is worth before anything is asked", async ({ page, open }) => {
  await open(async () => ({ recipes: [sampleRecipe] }));
  await expect(page.getByText("That does not replace reading labels")).toBeVisible();
  await page.getByLabel("Ingredients, separated by commas").fill("eggs");
  await page.getByRole("button", { name: "Suggest recipes" }).click();
  await expect(page.locator("#status")).toHaveText("1 recipe.");
  await expect(page.locator("#diet-notice")).toBeHidden();
});
