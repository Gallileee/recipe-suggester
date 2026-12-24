import type { CheckedRecipe } from "./check.js";
import { leadingNumber, parseAmount, PIECES, rounded, VAGUE, type Family } from "./shopping.js";

// Cooking for another number of people. Used by the page, so nothing here may depend on Node.

export const MAX_SERVINGS = 50;

const isServings = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_SERVINGS;

/** One number and one unit, so that the shopping list can read the result again. */
function format(total: number, family: Family, unit: string | undefined): string {
  if (family === PIECES) return unit ? `${rounded(total)} ${total > 1 ? "pcs" : "pc"}` : rounded(total);
  if (family.metric) return family.format(total >= 10 ? Math.round(total) : total);
  if (Object.hasOwn(family.units, "tbsp")) {
    const spoons = total / 3;
    return spoons >= 1 && Number.isInteger(Math.round(spoons * 1e6) / 1e6 * 4) ? `${rounded(spoons)} tbsp` : `${rounded(total)} tsp`;
  }
  return family.format(total);
}

/** The amount times `factor`, or undefined when it is not fully understood: ranges, "1 can (400 g)", "a handful". */
export function scaleQuantity(text: string, factor: number): string | undefined {
  if (VAGUE.test(text.trim())) return text;
  const number = leadingNumber(text);
  if (!number) return undefined;
  if (/^\s+(?:extra[- ])?(?:large|medium|small)$/i.test(number.rest)) {
    const count = rounded(number.value * factor);
    return count === "0" ? undefined : count + number.rest;
  }
  const amount = parseAmount(text);
  if (!amount) return undefined;
  const total = amount.value * factor;
  if (rounded(total) === "0") return undefined;
  const [, unit, note] = /^\s*(\p{L}+)?\.?\s*(.*)$/su.exec(number.rest)!;
  return format(total, amount.family, unit) + (note.startsWith("(") ? ` ${note}` : note);
}

/** Can this recipe be cooked for another number of people? A model can also answer "0 servings". */
export const canScale = (recipe: Pick<CheckedRecipe, "servings">) => isServings(recipe.servings);

/**
 * The recipe for another number of people. Always start from the original, or roundings add up. Warnings stay; only
 * the one about the number of servings is settled by scaling.
 */
export function scaleRecipe(recipe: CheckedRecipe, servings: number): CheckedRecipe {
  if (servings === recipe.servings || !canScale(recipe) || !isServings(servings)) return recipe;
  const people = `${recipe.servings} ${recipe.servings === 1 ? "serving" : "servings"}`;
  return {
    ...recipe,
    servings,
    ingredients: recipe.ingredients.map((i) => ({
      ...i,
      quantity: scaleQuantity(i.quantity, servings / recipe.servings) ?? [i.quantity.trim(), `for ${people}`].filter(Boolean).join(", "),
    })),
    notes: recipe.notes.filter(({ kind }) => kind !== "servings"),
  };
}

/** What scaling did not do. Undefined if nothing was scaled. */
export function scaleNotice(from: number, to: number): string | undefined {
  if (from === to) return undefined;
  return `Amounts changed from ${from} to ${to} servings. The steps and the cook time are still for ${from}.` +
    (to > from ? " You may need more than you have at home." : "");
}
