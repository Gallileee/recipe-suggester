import type { CheckedRecipe, Note } from "./check.js";
import { dietNotice, dietWarnings, uncheckedDiets } from "./diet.js";
import { formatRecipe } from "./format.js";
import { words } from "./ingredients.js";
import { MAX_SERVINGS, scaleNotice, scaleRecipe } from "./scale.js";

// Recipes kept in the browser. Used by the page, so nothing here may depend on Node.

export const SAVED_KEY = "recipe-suggester.saved";
const BROKEN_KEY = `${SAVED_KEY}.unreadable`;

export interface SavedRecipe {
  /** As it was answered and checked, never scaled. */
  recipe: CheckedRecipe;
  /** Every diet it was asked for or saved with. It is checked for all of them from then on. */
  diets: string[];
  /** The number of servings chosen on the page. */
  servings: number;
  savedAt: string;
}

type Store = Pick<Storage, "getItem" | "setItem">;

/** The same recipe has the same key, whatever its notes say. */
export function recipeKey({ title, ingredients, steps }: CheckedRecipe): string {
  return JSON.stringify([title, ingredients.map((i) => [i.name, i.quantity, i.inFridge, !!i.doubtful]), steps]);
}

/** Look for diet conflicts again. Warnings the recipe already has always stay. */
export function recheck(recipe: CheckedRecipe, diets: string[]): CheckedRecipe {
  const known = new Set(recipe.notes.map(({ text }) => text));
  const found = new Set(diets.flatMap((diet) => [
    ...dietWarnings(diet, recipe),
    ...uncheckedDiets(diet).map((part) => `"${part}" could not be checked. Check every ingredient for it yourself.`),
  ]));
  const added = [...found].filter((text) => !known.has(text)).map((text): Note => ({ kind: "diet", text }));
  return added.length > 0 ? { ...recipe, notes: [...recipe.notes, ...added] } : recipe;
}

/** One recipe from two copies: the first one, with every diet and warning of both. */
export function joinSaved<T extends { recipe: Pick<CheckedRecipe, "notes">; diets: string[] }>(copy: T, other: { recipe: Pick<CheckedRecipe, "notes">; diets: string[] }): T {
  const known = new Set(copy.recipe.notes.map(({ text }) => text));
  return {
    ...copy,
    recipe: { ...copy.recipe, notes: [...copy.recipe.notes, ...other.recipe.notes.filter(({ text }) => !known.has(text))] },
    diets: [...new Set([...copy.diets, ...other.diets])],
  };
}

/** The restrictions of two tabs in one text, without saying the same twice. */
export function joinDiets(stored: string, own: string): string {
  const clauses = (text: string) => text.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean);
  const has = (text: string, other: string) => clauses(other).every((clause) => clauses(text).includes(clause));
  if (has(stored, own)) return stored;
  return has(own, stored) ? own : `${stored}, ${own}`;
}

// ---------- Storage ----------

const isText = (value: unknown): value is string => typeof value === "string";
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

export function isSaved(value: unknown): value is SavedRecipe {
  if (!isObject(value) || !isObject(value.recipe)) return false;
  const { recipe, diets, servings, savedAt } = value;
  const { title, steps, notes, ingredients } = recipe;
  return (
    isText(title) && Number.isInteger(recipe.servings) && Number.isInteger(recipe.estimatedCookTimeMinutes) &&
    Array.isArray(steps) && steps.every(isText) &&
    Array.isArray(notes) && notes.every((n) => isObject(n) && isText(n.kind) && isText(n.text)) &&
    Array.isArray(ingredients) &&
    ingredients.every((i) => isObject(i) && isText(i.name) && isText(i.quantity) && typeof i.inFridge === "boolean") &&
    Array.isArray(diets) && diets.every(isText) &&
    Number.isInteger(servings) && (servings === recipe.servings || ((servings as number) >= 1 && (servings as number) <= MAX_SERVINGS)) &&
    isText(savedAt) && !Number.isNaN(Date.parse(savedAt))
  );
}

function readAll(storage: Store): { items: SavedRecipe[]; others: unknown[]; broken?: string } {
  const text = storage.getItem(SAVED_KEY);
  if (text === null) return { items: [], others: [] };
  try {
    const all: unknown = JSON.parse(text);
    if (Array.isArray(all)) return { items: all.filter(isSaved), others: all.filter((item) => !isSaved(item)) };
  } catch {
    // Handled like any other text that is not a list.
  }
  return { items: [], others: [], broken: text };
}

export function readSaved(storage: Store): { items: SavedRecipe[]; unreadable: number } {
  const { items, others, broken } = readAll(storage);
  return { items, unreadable: others.length + (broken === undefined ? 0 : 1) };
}

/**
 * Change what is stored now, not what this tab read earlier: another tab may have saved something since. What cannot be
 * read is kept as it is. Throws if the browser refuses to store it.
 */
export function updateSaved(storage: Store, change: (items: SavedRecipe[]) => SavedRecipe[]): SavedRecipe[] {
  const { items, others, broken } = readAll(storage);
  if (broken !== undefined) storage.setItem(BROKEN_KEY, broken);
  const changed = change(items);
  storage.setItem(SAVED_KEY, JSON.stringify([...changed, ...others]));
  return changed;
}

// ---------- Search and export ----------

/** Every word of the query is in the title or an ingredient, also as a part: "tom" finds "Cherry tomatoes". */
export function matches({ recipe }: Pick<SavedRecipe, "recipe">, query: string): boolean {
  const text = words([recipe.title, ...recipe.ingredients.map((i) => i.name)].join(" ")).join(" ");
  return words(query).every((word) => text.includes(word));
}

/** Plain text, as the page shows it: chosen servings and the warnings for the diet that is entered now. */
export function exportText(items: SavedRecipe[], diet: string): string {
  const recipes = items.map(({ recipe, diets, servings }, i) => {
    const shown = recheck(scaleRecipe(recipe, servings), [...diets, diet]);
    const about = [
      diets.length > 0 ? `Saved with the dietary restriction: ${diets.join("; ")}` : "",
      scaleNotice(recipe.servings, shown.servings) ?? "",
    ].filter(Boolean);
    const [title, facts, ...rest] = formatRecipe(shown, i).split("\n");
    return [title, facts, ...about.map((line) => `   ${line}`), ...rest].join("\n");
  });
  const notice = dietNotice(diet) ?? "Ingredient names are only checked for obvious conflicts. That does not replace reading labels.";
  return [
    "Saved recipes",
    ...(diet ? [`Dietary restriction now: ${diet}`] : []),
    notice,
    "",
    recipes.join(`\n\n${"-".repeat(60)}\n\n`),
    "",
    "[x] = you had it when you saved the recipe   [ ] = missing",
    "",
  ].join("\n");
}
