import { ProviderError } from "../../providers/types.js";
import { sampleRecipe } from "../helpers.js";
import { expect, test } from "./fixtures.js";

test("Cancel stops the attempts on the server and lets the user try again", async ({ page, open }) => {
  let calls = 0;
  let healthy = false;
  await open(async () => {
    calls++;
    if (healthy) return { recipes: [sampleRecipe] };
    throw new ProviderError("busy", true, 429, 700);
  });
  const cancel = page.getByRole("button", { name: "Cancel" });
  const submit = page.getByRole("button", { name: "Suggest recipes" });
  await expect(cancel).toBeHidden();
  await page.getByLabel("Ingredients, separated by commas").fill("eggs");
  await submit.click();
  await expect.poll(() => calls).toBe(1);
  await expect(submit).toBeDisabled();
  await cancel.press("Enter");
  await expect(page.locator("#status")).toContainText("Cancelled.");
  await expect(page.locator("#status")).not.toHaveClass("error");
  await expect(cancel).toBeHidden();
  await expect(submit).toBeFocused();
  await page.waitForTimeout(1_200); // the next attempt was due after 700 ms
  expect(calls).toBe(1);

  healthy = true;
  await submit.click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(cancel).toBeHidden();
  expect(calls).toBe(2);
});

test("leaving the page stops the running call", async ({ page, open }) => {
  let signal: AbortSignal | undefined;
  await open((req) => { signal = req.signal; return new Promise(() => {}); });
  await page.getByLabel("Ingredients, separated by commas").fill("eggs");
  await page.getByRole("button", { name: "Suggest recipes" }).click();
  await expect.poll(() => signal !== undefined).toBe(true);
  await page.goto("about:blank");
  await expect.poll(() => signal?.aborted).toBe(true);
});
