import { dietWarnings, findDietConflicts } from "./diet.js";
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
  /** 2 = has a food the diet forbids, 1 = may have one, 0 = none was found. */
  dietRisk: 0 | 1 | 2;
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

  let dietRisk: CheckResult["dietRisk"] = 0;
  const diet = constraints.dietary ?? "";
  const names = recipe.ingredients.map((i) => i.name);
  const warnings = dietWarnings(diet, recipe);
  notes.push(...warnings.map((text): Note => ({ kind: "diet", text })));
  if (warnings.length > 0) dietRisk = 1; // a doubt is worth a note, not another paid call
  for (const { food, label, sure } of findDietConflicts(diet, names)) {
    if (!sure) continue;
    dietRisk = 2;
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

  return { recipe: { ...recipe, ingredients, notes }, reasons, dietRisk };
}

const titleKey = ({ recipe }: CheckResult) => recipe.title.trim().toLowerCase();

/**
 * The best recipes of two answers, as many as the longer one had. The diet decides first: a recipe without a conflict
 * is never replaced by one that has one, however well that fits otherwise.
 */
export function pickBest(first: CheckResult[], second: CheckResult[]): CheckResult[] {
  const worse = (a: CheckResult, b: CheckResult) => a.dietRisk - b.dietRisk || a.reasons.length - b.reasons.length;
  const byTitle = new Map<string, CheckResult>();
  for (const result of [...first, ...second]) {
    const same = byTitle.get(titleKey(result));
    if (!same || worse(result, same) <= 0) byTitle.set(titleKey(result), result);
  }
  return [...byTitle.values()].sort(worse).slice(0, Math.max(first.length, second.length));
}
