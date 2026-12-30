import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { sampleRecipe } from "../helpers.js";
import { expect, test } from "./fixtures.js";

const KEY = "recipe-suggester.saved";
const recipe = (title: string, ...names: string[]) => ({
  ...sampleRecipe, title, steps: ["Cook it."], notes: [] as object[], ingredients: names.map((name) => ({ name, quantity: "100 g", inFridge: false })),
});
const item = (title: string, names: string[] = ["rice"], more: object = {}) => ({
  recipe: recipe(title, ...names), diets: [] as string[], servings: 2, savedAt: "2026-12-24T10:00:00.000Z", ...more,
});
const answer = async () => ({ recipes: [recipe("Butter cake", "butter", "peanuts"), recipe("Tomato soup", "tomatoes")] });

const region = (page: Page) => page.getByRole("region", { name: "Saved recipes" });
const titles = (page: Page) => region(page).getByRole("article").getByRole("heading", { level: 3 });
const stored = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "[]"), KEY);
const panel = (page: Page) => page.getByRole("group", { name: "Import" });

async function store(page: Page, ...items: object[]) {
  await page.evaluate(([key, text]) => localStorage.setItem(key, text), [KEY, JSON.stringify(items)]);
  await page.reload();
}
const choose = (page: Page, text: string, name = "backup.json") =>
  page.locator("#import-file").setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) });
const backup = (...recipes: object[]) => JSON.stringify({ app: "recipe-suggester", version: 1, recipes });

test("a downloaded backup brings everything back in an empty browser", async ({ page, open }) => {
  await open(answer);
  await page.getByLabel("Ingredients, separated by commas").fill("rice");
  await page.getByLabel("Dietary restriction").fill("vegan");
  await page.getByRole("button", { name: "Suggest recipes" }).click();
  await page.getByRole("button", { name: "Save recipe: Butter cake" }).click();
  await region(page).getByText("Ingredients and steps").click();
  await region(page).getByRole("button", { name: "More servings" }).click();
  const before = await stored(page);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download backup" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^saved-recipes-\d{4}-\d\d-\d\d\.json$/);
  const text = await readFile((await download.path())!, "utf8");

  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByRole("button", { name: "Download backup" })).toBeHidden();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Import backup" }).click()]);
  await chooser.setFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await expect(panel(page)).toContainText("1 recipe in the file: 1 new, 0 already saved.");
  await expect(page.getByRole("heading", { name: "Import backup.json" })).toBeFocused();
  expect(await stored(page)).toEqual([]); // nothing happens before the decision
  await expect(page.getByRole("button", { name: "Replace my recipes" })).toBeHidden();
  await page.getByRole("button", { name: "Add 1 recipe" }).click();
  await expect(titles(page)).toHaveText(["Butter cake"]);
  await expect(region(page).getByRole("article")).toContainText('"butter" does not look vegan');
  await expect(region(page).getByRole("article")).toContainText("serves 3");
  expect(await stored(page)).toEqual(before);
});

test("adding joins what is already saved, and Undo takes only the import back", async ({ page, open }) => {
  await open(answer);
  await store(page, item("Fried rice"), item("Peanut stew", ["peanuts"]));
  const before = await stored(page);
  await choose(page, backup(item("Peanut stew", ["peanuts"], { diets: ["nut-free"] }), item("Lentil soup"), item("Lentil soup"), { broken: true }));
  await expect(panel(page).getByRole("listitem")).toHaveText([
    "2 recipes in the file: 1 new, 1 already saved.",
    "1 recipe you already have will also get the diets and warnings from the file.",
    "1 recipe listed more than once will be added once.",
    "1 recipe could not be read and will be left out.",
    "Replacing removes 1 recipe you have saved that is not in the file.",
  ]);
  await page.getByRole("button", { name: "Add 1 recipe" }).click();
  await expect(titles(page)).toHaveCount(3);
  const stew = region(page).getByRole("article").filter({ hasText: "Peanut stew" });
  await expect(stew).toContainText("does not look nut-free");
  await expect(page.getByText("Added 1 recipe.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(titles(page)).toHaveCount(2);
  await expect(stew).not.toContainText("does not look nut-free");
  expect(await stored(page)).toEqual(before);
});

test("replacing can be undone, with the shopping list, and after deleting something else", async ({ page, open }) => {
  await open(answer);
  await store(page, item("Fried rice"), item("Pancakes", ["flour"]));
  await region(page).getByRole("article").filter({ hasText: "Pancakes" }).getByRole("checkbox").check();
  await choose(page, backup(item("Lentil soup"), item("Bean chili")));
  await page.getByRole("button", { name: "Replace my recipes" }).click();
  await expect(titles(page)).toHaveText(["Lentil soup", "Bean chili"]);
  await expect(page.getByRole("region", { name: "Shopping list" })).toBeHidden();
  await page.getByRole("button", { name: "Delete: Bean chili" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(titles(page)).toHaveCount(2);
  await expect(page.getByText("Removed 2 recipes, added 2.")).toBeVisible(); // the step before is still there
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(titles(page)).toHaveText(["Fried rice", "Pancakes"]);
  await expect(page.getByRole("region", { name: "Shopping list" })).toContainText("flour: 100 g");
});

for (const diet of ["vegan", "nut-free"]) test(`a search for ${diet} between the import and Undo is not forgotten`, async ({ page, open }) => {
  await open(answer);
  await store(page, { ...item("Butter cake", ["butter", "peanuts"]) });
  await choose(page, backup({ ...item("Butter cake", ["butter", "peanuts"]), diets: ["nut-free"] }));
  await page.getByRole("button", { name: "Update 1 recipe" }).click();
  await page.getByLabel("Ingredients, separated by commas").fill("rice");
  await page.getByLabel("Dietary restriction").fill(diet);
  await page.getByRole("button", { name: "Suggest recipes" }).click();
  await expect(page.locator("#status")).toHaveText("2 recipes.");
  await page.getByRole("button", { name: "Undo" }).click();
  expect((await stored(page))[0].diets).toContain(diet);
});

test("a bad, foreign, huge or hostile file changes nothing", async ({ page, open }) => {
  await open(answer);
  await store(page, item("Fried rice"));
  const before = await stored(page);
  const alert = page.getByRole("alert");
  for (const [text, message] of [
    ["{broken", "damaged"], ['{"recipes":[]}', "not a backup"], [backup(), "no recipes in this backup"], [backup({ a: 1 }), "None of the recipes"],
    [" ".repeat(20_000_001), "too large"], ["Saved recipes\n", "only for reading"],
  ]) {
    await choose(page, text);
    await expect(alert).toContainText(message);
    await expect(alert).toContainText("Nothing was changed.");
    await expect(panel(page)).toBeHidden();
  }
  expect(await stored(page)).toEqual(before);

  const html = "<img src=x onerror=alert(1)>";
  await choose(page, backup(item(html)), `${html}.json`);
  await expect(alert).toBeHidden();
  await page.getByRole("button", { name: "Add 1 recipe" }).click();
  await expect(titles(page).last()).toHaveText(html);
  await expect(page.locator("img")).toHaveCount(0);
});

test("a full storage keeps the old recipes and the file, another tab is taken into account", async ({ page, open, context }) => {
  await open(answer);
  await store(page, item("Fried rice"));
  await choose(page, backup(item("Lentil soup"), item("Pancakes", ["flour"])));
  const other = await context.newPage();
  await other.goto(page.url());
  await choose(other, backup(item("Pancakes", ["flour"])));
  await other.getByRole("button", { name: "Add 1 recipe" }).click();
  await expect(panel(page)).toContainText("1 new, 1 already saved");

  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { Storage.prototype.setItem = original; throw new DOMException("full", "QuotaExceededError"); };
  });
  await page.getByRole("button", { name: "Add 1 recipe" }).click();
  await expect(page.getByRole("alert")).toContainText("was not saved");
  await expect(titles(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Add 1 recipe" }).click(); // the file is still there to try again
  await expect(titles(page)).toHaveCount(3);
});

test("adding stops at a total, replacing and restoring do not", async ({ page, open }) => {
  await open(answer);
  const many = (name: string, n: number) => backup(...Array.from({ length: n }, (_, i) => item(`${name} ${i}`)));
  await choose(page, many("Soup", 1200)); // a restore into an empty browser
  await page.getByRole("button", { name: "Add 1200 recipes" }).click();
  await expect(page.getByRole("link", { name: "Saved recipes (1200)" })).toBeVisible();
  await choose(page, many("Cake", 2));
  await expect(panel(page)).toContainText("more than 1000");
  await expect(page.getByRole("button", { name: "Add 2 recipes" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Replace my recipes" })).toBeVisible();
});

test("Undo leaves a recipe that another tab has saved again", async ({ page, open, context }) => {
  await open(answer);
  await choose(page, backup(item("Butter cake", ["butter", "peanuts"])));
  await page.getByRole("button", { name: "Add 1 recipe" }).click();
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByLabel("Ingredients, separated by commas").fill("rice");
  await other.getByRole("button", { name: "Suggest recipes" }).click();
  await other.getByRole("button", { name: "Delete: Butter cake" }).click();
  await other.getByLabel("Dietary restriction").fill("nut allergy");
  await other.getByRole("button", { name: "Save recipe: Butter cake" }).click();
  await expect(region(page)).toContainText("does not look nut-free");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#undo")).toBeHidden();
  expect((await stored(page)).map((i: { diets: string[] }) => i.diets)).toEqual([["nut allergy"]]);
});

test("the old import cannot be used while another file is read", async ({ page, open }) => {
  await open(answer);
  await choose(page, backup(item("Fried rice")));
  await expect(panel(page)).toBeVisible();
  await page.evaluate(() => { File.prototype.text = () => new Promise(() => {}); });
  await choose(page, backup(item("Lentil soup")));
  await expect(panel(page)).toBeHidden();
});

test("typing ingredients compares once, after a pause", async ({ page, open }) => {
  await open(answer);
  await store(page, item("Fried rice"));
  await page.getByLabel("Compare with the ingredients above").check();
  await page.clock.install();
  await page.evaluate(() => {
    const seen = window as unknown as { renders: number };
    seen.renders = 0;
    new MutationObserver(() => { seen.renders++; }).observe(document.getElementById("saved-list")!, { childList: true });
  });
  const renders = () => page.evaluate(() => (window as unknown as { renders: number }).renders);
  await page.clock.pauseAt(Date.now() + 60_000);
  await page.getByLabel("Ingredients, separated by commas").pressSequentially("rice");
  expect(await renders()).toBe(0);
  await page.clock.runFor(200);
  await expect(region(page)).toContainText("1 of 1 recipe has nothing missing");
  expect(await renders()).toBe(1);
});

test("a long list is shown in portions, and all of it can be searched", async ({ page, open }) => {
  await open(answer);
  await choose(page, backup(...Array.from({ length: 60 }, (_, i) => item(`Recipe no. ${i + 1}`))));
  await page.getByRole("button", { name: "Add 60 recipes" }).click();
  await expect(titles(page)).toHaveCount(50);
  await page.getByRole("button", { name: "Show more (10 left)" }).click();
  await expect(titles(page)).toHaveCount(60);
  await expect(region(page).getByRole("article").nth(50).locator("summary")).toBeFocused();
  await expect(page.getByRole("button", { name: "Show more" })).toBeHidden();
  await page.getByLabel("Search by title or ingredient").fill("recipe");
  await expect(titles(page)).toHaveCount(50);
});

test("saved recipes are compared with today's ingredients, without a request and without changing them", async ({ page, open }) => {
  await open(answer);
  await store(page, item("Pancakes", ["flour", "milk"]), item("Fried rice", ["cooked rice", "eggs"]), item("Omelette", ["eggs"]));
  const before = await stored(page);
  let asked = 0;
  page.on("request", (request) => { if (request.url().includes("/api/recipes")) asked++; });
  await page.getByLabel("Compare with the ingredients above").check();
  await expect(region(page)).toContainText("Enter your ingredients at the top");
  await expect(titles(page)).toHaveText(["Pancakes", "Fried rice", "Omelette"]);

  await page.getByLabel("Ingredients, separated by commas").fill("rice, egg");
  await expect(titles(page)).toHaveText(["Omelette", "Fried rice", "Pancakes"]);
  await expect(region(page)).toContainText("2 of 3 recipes have nothing missing, but in 1 of them there is something to check.");
  const rice = region(page).getByRole("article").filter({ hasText: "Fried rice" });
  await expect(rice).toContainText("no missing ingredients, 1 to check");
  await rice.getByRole("checkbox").check();
  await region(page).getByRole("article").filter({ hasText: "Pancakes" }).getByRole("checkbox").check();
  const list = page.getByRole("region", { name: "Shopping list" });
  await expect(list.getByRole("listitem")).toHaveText(["flour: 100 g", "milk: 100 g", "cooked rice: 100 g"]);
  await expect(list.getByRole("heading", { name: "Check at home" })).toBeVisible();

  await page.getByLabel("Compare with the ingredients above").uncheck();
  await expect(titles(page)).toHaveText(["Pancakes", "Fried rice", "Omelette"]);
  await expect(rice).toContainText("2 missing ingredients");
  expect(await stored(page)).toEqual(before);
  expect(asked).toBe(0);
});
