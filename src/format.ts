import type { CheckedRecipe } from "./check.js";

// Used by the CLI and, as a module, by the page. Nothing here may depend on Node.

export function formatRecipe(recipe: CheckedRecipe, index: number): string {
  const out: string[] = [];
  out.push(`${index + 1}. ${recipe.title}`);
  out.push(`   Cook time: ~${recipe.estimatedCookTimeMinutes} min | Servings: ${recipe.servings}`);
  for (const note of recipe.notes) out.push(`   ! ${note.text}`);
  out.push("");
  out.push("   Ingredients:");
  for (const ing of recipe.ingredients) {
    const mark = ing.inFridge ? "[x]" : "[ ]";
    const note = ing.doubtful ? "   <- CHECK" : ing.inFridge ? "" : "   <- MISSING";
    out.push(`     ${mark} ${ing.name} (${ing.quantity})${note}`);
  }
  out.push("");
  out.push("   Steps:");
  recipe.steps.forEach((step, i) => out.push(`     ${i + 1}) ${step}`));
  return out.join("\n");
}
