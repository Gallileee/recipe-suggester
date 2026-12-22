import type { Provider } from "../providers/types.js";

export const sampleRecipe = {
  title: "Egg fried rice",
  servings: 2,
  estimatedCookTimeMinutes: 15,
  ingredients: [
    { name: "eggs", quantity: "2", inFridge: true },
    { name: "soy sauce", quantity: "1 tbsp", inFridge: false },
  ],
  steps: ["Fry the eggs.", "Add rice and soy sauce."],
};

export function fakeProvider(generate: Provider["generate"]): Provider {
  return { name: "fake", model: "fake-1", generate };
}
