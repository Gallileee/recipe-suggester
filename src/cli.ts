#!/usr/bin/env node
import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { dietNotice } from "./diet.js";
import { formatRecipe } from "./format.js";
import { DEMO_NOTICE } from "./providers/demo.js";
import { currentProvider, RecipeError, splitIngredients, suggestRecipes, type RecipeRequest } from "./recipes.js";
import { formatShoppingList, parseChoice, shoppingList } from "./shopping.js";

const HELP = `Usage: npm start -- [options] <ingredient> [ingredient ...]

Ingredients can be given as separate words or as one comma-separated string:
  npm start -- "eggs, rice, spinach, garlic"

Options (all optional):
  -d, --diet <text>        Dietary restriction, e.g. vegetarian, vegan, gluten-free
                           (obvious conflicts give a warning; always read labels)
  -c, --cuisine <text>     Preferred cuisine, e.g. italian, mexican
  -t, --max-time <min>     Maximum total cook time in minutes
  -s, --servings <n>       Number of servings (default 2)
  -l, --shopping-list      Add one shopping list with the missing ingredients; in a terminal
                           you choose for which recipes, otherwise it is for all of them
      --demo               Show built-in sample recipes: no AI, no API key
      --json               Print raw JSON instead of formatted text
  -h, --help               Show this help

AI provider: chosen from the API key in .env (ANTHROPIC_API_KEY, OPENAI_API_KEY
or GEMINI_API_KEY, in that order), or forced with PROVIDER=anthropic|openai|gemini|demo.`;

function parseNumber(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (Number.isNaN(n)) throw new RecipeError(`${name} must be a number, got "${value}".`);
  return n;
}

/** Ask which recipes to shop for. Without a person at a terminal (or when they press Ctrl+D) it is all of them. */
async function chooseRecipes(count: number): Promise<number[]> {
  const all = parseChoice("", count)!;
  if (!process.stdin.isTTY || !process.stdout.isTTY) return all;
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const closed = new Promise<string>((resolve) => terminal.once("close", () => resolve("")));
  try {
    for (;;) {
      const answer = await Promise.race([terminal.question("\nShopping list for which recipes? (e.g. 1,3 - Enter for all) "), closed]);
      const choice = parseChoice(answer, count);
      if (choice) return choice;
      console.log(`Type numbers from 1 to ${count}, separated by commas.`);
    }
  } finally {
    terminal.close();
  }
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      diet: { type: "string", short: "d" },
      cuisine: { type: "string", short: "c" },
      "max-time": { type: "string", short: "t" },
      servings: { type: "string", short: "s" },
      "shopping-list": { type: "boolean", short: "l" },
      demo: { type: "boolean" },
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });

  if (values.help || positionals.length === 0) {
    console.log(HELP);
    process.exitCode = values.help ? 0 : 1;
    return;
  }

  const request: RecipeRequest = {
    ingredients: positionals.flatMap(splitIngredients),
    constraints: {
      dietary: values.diet,
      cuisine: values.cuisine,
      maxCookTimeMinutes: parseNumber(values["max-time"], "--max-time"),
      servings: parseNumber(values.servings, "--servings"),
    },
  };

  if (values.demo) process.env.PROVIDER = "demo";
  const provider = currentProvider();
  console.error(provider.name === "demo" ? `DEMO MODE: ${DEMO_NOTICE}` : `Asking ${provider.name} (${provider.model}) for recipe ideas...`);
  const recipes = await suggestRecipes(request, {
    provider,
    retry: {
      onRetry: (attempt, delayMs, err) =>
        console.error(`Transient error (${(err as Error).message}); retry ${attempt} in ${(delayMs / 1000).toFixed(1)} s...`),
    },
    onAskAgain: (problems) => console.error(`The answer broke some rules, asking once more:\n  ${problems.join("\n  ")}`),
  });

  if (values.json) {
    console.log(JSON.stringify(values["shopping-list"] ? { recipes, shoppingList: shoppingList(recipes) } : recipes, null, 2));
  } else {
    console.log("\n" + recipes.map(formatRecipe).join("\n\n" + "-".repeat(60) + "\n\n"));
    console.log("\n[x] = you have it   [ ] = missing, need to buy   ! = does not match your request");
  }
  const notice = dietNotice(request.constraints.dietary?.trim());
  if (notice) console.error(`\nAbout your diet: ${notice}`);

  if (values["shopping-list"] && !values.json) {
    const chosen = await chooseRecipes(recipes.length);
    console.log("\n" + formatShoppingList(shoppingList(chosen.map((i) => recipes[i]))));
  }
}

main().catch((err) => {
  if (err instanceof RecipeError) {
    console.error(`Error: ${err.message}${err.detail ? `\n${err.detail}` : ""}`);
  } else if (String((err as NodeJS.ErrnoException).code).startsWith("ERR_PARSE_ARGS")) {
    console.error(`Error: ${(err as Error).message}`);
  } else {
    console.error("Unexpected error:", err);
  }
  process.exitCode = 1;
});
