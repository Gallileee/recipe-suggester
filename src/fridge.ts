import type { CheckedIngredient, CheckedRecipe } from "./check.js";
import { ingredientKey, isListed } from "./ingredients.js";

// Saved recipes against what is in the fridge today. Used by the page, so nothing here may depend on Node.

/**
 * The recipe with new marks. Only the same name counts as having it; a similar one ("rice" for "cooked rice") is a
 * doubt. Notes about the old marks go, every other note stays.
 */
export function markFridge(recipe: CheckedRecipe, listed: string[]): CheckedRecipe {
  const keys = new Set(listed.map(ingredientKey));
  return {
    ...recipe,
    ingredients: recipe.ingredients.map(({ name, quantity }): CheckedIngredient => {
      if (keys.has(ingredientKey(name))) return { name, quantity, inFridge: true };
      return isListed(name, listed) ? { name, quantity, inFridge: true, doubtful: true } : { name, quantity, inFridge: false };
    }),
    notes: recipe.notes.filter(({ kind }) => kind !== "fridge"),
  };
}

export interface FridgeCount {
  missing: number;
  /** Something similar is in the fridge. */
  doubtful: number;
}

export function countFridge({ ingredients }: Pick<CheckedRecipe, "ingredients">): FridgeCount {
  return {
    missing: ingredients.filter((i) => !i.inFridge).length,
    doubtful: ingredients.filter((i) => i.inFridge && i.doubtful).length,
  };
}

/** The recipe that needs the least comes first. */
export const leastMissingFirst = (a: FridgeCount, b: FridgeCount) => a.missing - b.missing || a.doubtful - b.doubtful;
