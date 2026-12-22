import { findDietConflicts } from "./diet.js";
import { ingredientKey, isListed } from "./ingredients.js";
import { DEFAULT_SERVINGS, type Recipe, type RecipeRequest } from "./recipes.js";

export interface Note {
  kind: "time" | "servings" | "diet" | "fridge";
  text: string;
}

export type CheckedIngredient = Recipe["ingredients"][number] & {
  /** The model's "in the fridge" mark does not agree with what the user listed. */
  doubtful?: true;
};

export interface CheckedRecipe extends Omit<Recipe, "ingredients"> {
  ingredients: CheckedIngredient[];
  /** Where the recipe does not match the request. Empty when nothing was found. */
  notes: Note[];
}

export interface CheckResult {
  recipe: CheckedRecipe;
  /** Broken rules worth asking again for, in words for the model. Never contains text from an answer or the user. */
  reasons: string[];
}

const quoted = (names: string[]) => names.map((name) => `"${name}"`).join(", ");

/** Compare one recipe with what was asked for. The model's claims are checked, not trusted. */
export function checkRecipe(recipe: Recipe, { ingredients: listed, constraints }: RecipeRequest): CheckResult {
  const notes: Note[] = [];
  const reasons: string[] = [];

  const minutes = recipe.estimatedCookTimeMinutes;
  const limit = constraints.maxCookTimeMinutes;
  if (minutes < 1) {
    notes.push({ kind: "time", text: `The cook time (${minutes} min) cannot be right.` });
    reasons.push(`says it takes ${minutes} minutes, which cannot be right`);
  } else if (limit !== undefined && minutes > limit) {
    notes.push({ kind: "time", text: `Takes about ${minutes} min, over your limit of ${limit} min.` });
    reasons.push(`takes ${minutes} minutes, the maximum is ${limit}`);
  }

  const servings = constraints.servings ?? DEFAULT_SERVINGS;
  if (recipe.servings !== servings) {
    notes.push({ kind: "servings", text: `Written for ${recipe.servings} servings, not ${servings}. Adjust the amounts.` });
    reasons.push(`is for ${recipe.servings} servings, not ${servings}`);
  }

  for (const { ingredient, food, label } of findDietConflicts(constraints.dietary ?? "", recipe.ingredients.map((i) => i.name))) {
    notes.push({ kind: "diet", text: `"${ingredient}" does not look ${label}.` });
    const reason = `contains ${food}, which is not ${label}`;
    if (!reasons.includes(reason)) reasons.push(reason);
  }

  // Names cannot settle synonyms, so these are doubts to show, not reasons to pay for another answer.
  const keys = new Set(listed.map(ingredientKey));
  const ingredients = recipe.ingredients.map((ing): CheckedIngredient => {
    const doubtful = ing.inFridge ? !isListed(ing.name, listed) : keys.has(ingredientKey(ing.name));
    return doubtful ? { ...ing, doubtful } : ing;
  });
  const unlisted = ingredients.filter((i) => i.doubtful && i.inFridge).map((i) => i.name);
  const overlooked = ingredients.filter((i) => i.doubtful && !i.inFridge).map((i) => i.name);
  if (unlisted.length > 0) {
    notes.push({ kind: "fridge", text: `Marked as in your fridge, but not on your list under that name: ${quoted(unlisted)}.` });
  }
  if (overlooked.length > 0) {
    notes.push({ kind: "fridge", text: `Marked as missing, but on your list: ${quoted(overlooked)}. You may need more than you have.` });
  }

  return { recipe: { ...recipe, ingredients, notes }, reasons };
}
