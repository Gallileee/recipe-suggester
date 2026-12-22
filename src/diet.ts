import { isPlantBased, words } from "./ingredients.js";

// A short list of obvious conflicts. It can only ever find a problem, never show that there is none:
// it sees ingredient names in English, not labels, traces or what a sauce is made of.

interface Food {
  words: Set<string>;
  /** "gluten-free flour": the name itself says it is fine. */
  free?: RegExp;
  /** Names that only look like a conflict. */
  except?: (nameWords: string[]) => boolean;
}

const food = (list: string, free?: RegExp, except?: Food["except"]): Food => ({ words: new Set(words(list)), free, except });
const has = (...options: string[]) => (nameWords: string[]) => options.some((w) => nameWords.includes(w));

const SUBSTITUTE = /\b(vegan|plant[- ]based|meatless|mock|faux)\b/i;
const NO_MEAT = /\b(vegan|plant[- ]based|meatless|mock|faux|vegetarian|veggie)\b/i;

const MEAT = food(
  "meat beef chicken pork bacon ham turkey lamb veal duck goose venison rabbit steak sausage salami chorizo pepperoni prosciutto pancetta meatball lard gelatin gelatine",
  NO_MEAT,
);
const PORK = food("pork bacon ham salami chorizo pepperoni prosciutto pancetta lard", NO_MEAT, has("turkey", "beef", "chicken"));
const FISH = food("fish salmon tuna cod anchovy sardine trout mackerel haddock tilapia halibut herring", NO_MEAT);
const SHELLFISH = food("shellfish shrimp prawn crab lobster mussel clam oyster scallop squid", NO_MEAT, has("mushroom"));
const DAIRY_WORDS = "milk butter cream cheese yogurt yoghurt buttermilk ghee whey parmesan mozzarella cheddar feta ricotta mascarpone halloumi paneer";
const notDairy = (nameWords: string[]) => isPlantBased(nameWords) || has("bean", "lettuce", "tartar")(nameWords);
const DAIRY = food(DAIRY_WORDS, /\b(vegan|plant[- ]based|(dairy|milk)[- ]free|non[- ]?dairy)\b/i, notDairy);
const LACTOSE = food(DAIRY_WORDS, /\b(vegan|plant[- ]based|(dairy|milk|lactose)[- ]free|non[- ]?dairy)\b/i, notDairy);
const EGG = food("egg mayonnaise mayo", /\b(vegan|plant[- ]based|eggless|egg[- ]free)\b/i);
const HONEY = food("honey", SUBSTITUTE);
const NUTS = food("nut peanut almond walnut cashew pecan hazelnut pistachio macadamia marzipan praline", /\bnut[- ]free\b/i);
const ALCOHOL = food("wine beer rum vodka whisky whiskey brandy sherry", /\b(alcohol[- ]free|non[- ]?alcoholic)\b/i, has("vinegar"));
const GLUTEN = food(
  "wheat flour bread breadcrumb baguette pasta spaghetti macaroni penne fettuccine linguine lasagna lasagne orzo ramen udon noodle couscous bulgur barley rye seitan semolina beer",
  /\bgluten[- ]free\b/i,
  has("rice", "corn", "maize", "almond", "coconut", "chickpea", "gram", "lentil", "oat", "buckwheat", "potato", "tapioca", "cassava", "glass", "squash"),
);
const SOY_SAUCE = /\bsoy sauce\b/i; // brewed with wheat

interface Diet {
  label: string;
  asked: RegExp;
  avoid: Food[];
}

const DIETS: Diet[] = [
  { label: "vegan", asked: /\bvegan/, avoid: [MEAT, FISH, SHELLFISH, DAIRY, EGG, HONEY] },
  { label: "vegetarian", asked: /\b(vegetarian|veggie)/, avoid: [MEAT, FISH, SHELLFISH] },
  { label: "pescatarian", asked: /\bpesc[ae]tarian/, avoid: [MEAT] },
  { label: "gluten-free", asked: /\b(gluten|wheat|co?eliac)/, avoid: [GLUTEN] },
  { label: "lactose-free", asked: /\blactose/, avoid: [LACTOSE] },
  { label: "dairy-free", asked: /\b(dairy|milk)/, avoid: [DAIRY] },
  { label: "nut-free", asked: /\b(pea)?nuts?\b/, avoid: [NUTS] },
  { label: "egg-free", asked: /\begg(s|less)?\b/, avoid: [EGG] },
  { label: "fish-free", asked: /\b(fish|seafood)\b/, avoid: [FISH] },
  { label: "shellfish-free", asked: /\b(shellfish|seafood|crustaceans?)\b/, avoid: [SHELLFISH] },
  { label: "pork-free", asked: /\bpork\b/, avoid: [PORK] },
  { label: "halal", asked: /\bhalal\b/, avoid: [PORK, ALCOHOL] },
  { label: "kosher", asked: /\bkosher\b/, avoid: [PORK, SHELLFISH] },
];

/** The parts of what the user typed that this list knows. "eggs are ok" is not a restriction. */
function knownDiets(diet: string): Diet[] {
  const restrictions = diet
    .toLowerCase()
    .split(/[,;.]|\bbut\b/)
    .filter((part) => !/\b(ok|okay|fine|allowed|eats?)\b/.test(part) || /\b(no|not|never|cannot)\b|n['’]t\b/.test(part))
    .join(", ")
    .replace(/\b(non|not)[- ](vegan|vegetarian)/g, "");
  return DIETS.filter(({ asked }) => asked.test(restrictions));
}

export interface DietConflict {
  ingredient: string;
  /** The word from our list, safe to put in a prompt. */
  food: string;
  label: string;
}

export function findDietConflicts(diet: string, ingredients: string[]): DietConflict[] {
  const diets = knownDiets(diet);
  return ingredients.flatMap((ingredient) => {
    const nameWords = words(ingredient);
    return diets.flatMap(({ label, avoid }) => {
      for (const item of avoid) {
        if (item.free?.test(ingredient)) continue;
        if (item === GLUTEN && SOY_SAUCE.test(ingredient)) return [{ ingredient, food: "soy sauce", label }];
        const match = nameWords.find((w) => item.words.has(w));
        if (match && !item.except?.(nameWords)) return [{ ingredient, food: match, label }];
      }
      return [];
    });
  });
}

/** What the diet check did and did not do. Shown with every answer to a request with a diet. */
export function dietNotice(diet: string | undefined): string | undefined {
  if (!diet) return undefined;
  const labels = knownDiets(diet).map(({ label }) => label);
  const checked =
    labels.length > 0
      ? `Ingredient names were only compared with a short list of obvious conflicts (${labels.join(", ")}). No warning does not mean a recipe is safe.`
      : `This app has no list of conflicts for "${diet}", so nothing was checked.`;
  return `${checked} This check does not replace reading labels: with an allergy, check every ingredient yourself.`;
}
