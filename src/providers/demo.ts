import type { GenerateRequest, Provider } from "./types.js";

/** Shown wherever demo recipes are shown. */
export const DEMO_NOTICE =
  "these are built-in sample recipes, not AI answers. Your ingredients only decide what is marked as missing; " +
  "diet, cuisine, time and servings are ignored.";

// Titles start with "Sample" so the label also survives --json output and copy and paste.
const SAMPLES = [
  {
    title: "Sample: Spinach and garlic fried rice",
    estimatedCookTimeMinutes: 20,
    ingredients: [
      ["cooked rice", "3 cups"],
      ["eggs", "2 pcs"],
      ["spinach", "100 g"],
      ["garlic", "2 cloves"],
      ["soy sauce", "1 tbsp"],
      ["vegetable oil", "1 tbsp"],
    ],
    steps: [
      "Slice the garlic and roughly chop the spinach.",
      "Scramble the eggs in half of the oil, then set them aside.",
      "Fry the garlic in the rest of the oil for 30 seconds, add the rice and stir-fry for 4 minutes.",
      "Add the spinach and soy sauce and cook until the spinach wilts.",
      "Fold the eggs back in and serve.",
    ],
  },
  {
    title: "Sample: Tomato and chickpea stew",
    estimatedCookTimeMinutes: 30,
    ingredients: [
      ["chickpeas", "400 g, cooked"],
      ["tomatoes", "400 g"],
      ["onion", "1 pc"],
      ["garlic", "2 cloves"],
      ["olive oil", "2 tbsp"],
      ["ground cumin", "1 tsp"],
    ],
    steps: [
      "Dice the onion and tomatoes and slice the garlic.",
      "Soften the onion in the oil over medium heat for 6 minutes.",
      "Add the garlic and cumin and stir for 1 minute.",
      "Add the tomatoes and chickpeas, cover and simmer for 15 minutes. Season to taste.",
    ],
  },
  {
    title: "Sample: Potato and cheese omelette",
    estimatedCookTimeMinutes: 25,
    ingredients: [
      ["eggs", "4 pcs"],
      ["potatoes", "300 g"],
      ["cheese", "50 g, grated"],
      ["butter", "1 tbsp"],
      ["black pepper", "1 pinch"],
    ],
    steps: [
      "Peel the potatoes and cut them into 1 cm cubes.",
      "Fry them in the butter over medium heat for 12 minutes, until soft and golden.",
      "Beat the eggs with the pepper and pour them over the potatoes.",
      "Sprinkle with the cheese, cover and cook over low heat for 5 minutes, until set.",
    ],
  },
] as const;

/** Lower-case words without plural endings: "Tomatoes" -> ["tomato"]. */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .map((word) => word.replace(/oes$/, "o").replace(/([^s])s$/, "$1"));
}

/** "rice" matches "cooked rice" and "cheddar cheese" matches "cheese". */
function isListed(name: string, listed: string[]): boolean {
  const wanted = words(name);
  return listed.some((item) => {
    const have = words(item);
    return have.length > 0 && (have.every((w) => wanted.includes(w)) || wanted.every((w) => have.includes(w)));
  });
}

/** Sample recipes instead of an AI. Only used when asked for; the answer is validated like any other. */
export function createDemoProvider(): Provider {
  return {
    name: "demo",
    model: "sample recipes",
    async generate(req: GenerateRequest) {
      return {
        recipes: SAMPLES.map((sample) => ({
          ...sample,
          servings: 2,
          ingredients: sample.ingredients.map(([name, quantity]) => ({
            name,
            quantity,
            inFridge: isListed(name, req.ingredients),
          })),
        })),
      };
    },
  };
}
