import { words } from "./ingredients.js";

// A list of obvious conflicts, built around the 14 allergens of EU food law (Regulation 1169/2011, Annex II).
// It can only ever find a problem, never show that there is none: it sees ingredient names in English, not labels,
// traces or what a sauce is made of. A missed allergen is worse than a false alarm, so when in doubt it warns.

/** Names are compared as normalized words with a space on both sides: " large tomato ". */
const normalize = (text: string) => ` ${words(text).join(" ")} `;
const list = (text: string) => text.split(",").map((term) => (term.includes("*") ? ` ${term.trim()} ` : normalize(term)));

interface Food {
  /** These are the food, or are made of it. "*bread" also matches flatbread. */
  sure: string[];
  /** Often made with it, but not always: worth a note, not another call to the provider. */
  maybe: string[];
  /** Exact names that only sound like it. Only these words are ignored, never the rest of the name. */
  except?: RegExp;
  /** The name itself says it is made without. */
  without?: RegExp;
}

function food(sure: string, { maybe = "", except, without }: { maybe?: string; except?: string; without?: string } = {}): Food {
  return {
    sure: list(sure),
    maybe: maybe ? list(maybe) : [],
    // At the end of the name only: "almond milk" is no milk, "almond milk chocolate" is.
    except: except ? new RegExp(`(?<= )(?:${except})(?= $)`) : undefined,
    without: without ? new RegExp(`(?<! (?:non|not)) (?:${without}) `) : undefined,
  };
}

const VEGAN = "vegan|plant based";
const MOCK = "(?:vegetarian|veggie|meatless|mock|faux) \\S+";
const MILK_PLANTS = "almond|cashew|coconut|hazelnut|hemp|macadamia|nut|oat|pea|peanut|pistachio|rice|seed|sesame|soy|soya|soybean|sunflower|walnut|flax";
const FLOUR_PLANTS =
  "rice|corn|maize|almond|coconut|chickpea|gram|lentil|bean|pea|buckwheat|potato|tapioca|cassava|quinoa|millet|sorghum|teff|soy|soya|banana|hazelnut|nut|glass|cellophane|shirataki|konjac|kelp|zucchini|courgette";

const MEAT = food(
  "meat, beef, veal, pork, bacon, ham, gammon, lamb, mutton, goat, chicken, turkey, duck, goose, venison, rabbit, pheasant, quail, steak, brisket, " +
    "oxtail, spare rib, short rib, sausage, hot dog, frankfurter, bratwurst, salami, chorizo, pepperoni, prosciutto, pancetta, guanciale, mortadella, " +
    "pastrami, bresaola, nduja, meatball, hamburger, liver, kidney, pate, foie gras, black pudding, lard, suet, tallow, gelatin, gelatine",
  {
    maybe: "mince, stock, broth, bouillon, gravy, marshmallow, rennet",
    except:
      "beef tomato|lamb (?:s )?lettuce|kidney bean|(?:chicken|hen|duck|goose|quail) egg|goat (?:s )?(?:cheese|milk|butter|yogurt|yoghurt)|" +
      `chicken of the wood|(?:vegetable|mushroom|fish) (?:stock|broth|bouillon)(?: cube)?|vegetable rennet|(?:soy|soya) mince|${MOCK}`,
    without: VEGAN,
  },
);
const PORK = food(
  "pork, bacon, ham, gammon, sausage, hot dog, frankfurter, bratwurst, salami, chorizo, pepperoni, prosciutto, pancetta, guanciale, mortadella, nduja, lard, black pudding",
  { maybe: "gelatin, gelatine, marshmallow", except: `(?:turkey|beef|chicken|lamb) (?:bacon|ham|sausage|salami|pepperoni|chorizo)|${MOCK}`, without: VEGAN },
);
const FISH = food(
  "*fish, salmon, tuna, cod, haddock, pollock, hake, halibut, plaice, sole, flounder, turbot, bass, seabass, bream, snapper, trout, mackerel, herring, kipper, " +
    "sardine, pilchard, sprat, anchovy, eel, carp, perch, tilapia, caviar, roe, surimi, bonito, dashi, worcestershire",
  { maybe: "caesar dressing, kimchi, sushi, seafood", without: `${VEGAN}|fish free` },
);
const CRUSTACEANS = food("shellfish, seafood, shrimp, prawn, crab, crabmeat, lobster, crayfish, crawfish, langoustine, scampi, krill", {
  maybe: "surimi, sushi, bisque", except: "crab apple", without: VEGAN,
});
const MOLLUSCS = food("shellfish, seafood, mussel, clam, oyster, scallop, squid, calamari, octopus, cuttlefish, snail, escargot, cockle, whelk, winkle, abalone, conch", {
  except: "oyster mushroom", without: VEGAN,
});
const EGG = food(
  "egg, mayonnaise, mayo, aioli, meringue, pavlova, hollandaise, bearnaise, omelette, omelet, frittata, quiche, custard, carbonara, eggnog, tartar sauce, tartare sauce",
  { maybe: "brioche, challah, pancake, waffle, cake, muffin, fresh pasta", without: `${VEGAN}|egg free|eggless` },
);
const DAIRY_FOODS =
  "milk, butter, cream, cheese, yogurt, yoghurt, buttermilk, buttercream, cheesecake, cheeseburger, creme fraiche, fromage, ghee, whey, casein, caseinate, lactose, " +
  "curd, quark, skyr, kefir, labneh, lassi, raita, tzatziki, parmesan, parmigiano, grana padano, pecorino, mozzarella, burrata, cheddar, feta, ricotta, " +
  "mascarpone, halloumi, paneer, brie, camembert, gouda, edam, emmental, gruyere, manchego, provolone, gorgonzola, stilton, roquefort, monterey jack, " +
  "queso, gelato, custard, bechamel, alfredo, milkshake, cheesy, dulce de leche, nutella";
const dairy = (free: string) =>
  food(DAIRY_FOODS, {
    maybe: "chocolate, pesto, margarine, brioche, caesar dressing",
    except: `(?:${MILK_PLANTS}) (?:milk|butter|cream|yogurt|yoghurt|creamer)|(?:apple|cocoa|cacao|shea|pumpkin) butter|butter (?:bean|lettuce)|cream of (?:tartar|coconut)|(?:bean|tofu) curd`,
    without: `${VEGAN}|dairy free|milk free|non dairy${free}`,
  });
const DAIRY = dairy("");
const LACTOSE = dairy("|lactose free");
const HONEY = food("honey, beeswax", { without: VEGAN });
const GLUTEN = food(
  "wheat, *wheat, wholemeal, flour, bread, *bread, breadcrumb, panko, crouton, toast, baguette, ciabatta, focaccia, sourdough, brioche, croissant, bagel, pita, pitta, " +
    "naan, bun, bread roll, pizza, pastry, filo, phyllo, pasta, spaghetti, macaroni, penne, fusilli, rigatoni, farfalle, fettuccine, linguine, tagliatelle, " +
    "lasagna, lasagne, orzo, ravioli, tortellini, cannelloni, vermicelli, noodle, ramen, udon, wonton, gyoza, couscous, bulgur, freekeh, farro, spelt, kamut, einkorn, " +
    "emmer, triticale, barley, malt, rye, seitan, semolina, durum, matzo, tempura, breaded, beer, ale, lager, soy sauce, soya sauce, shoyu",
  {
    maybe:
      "oat, oatmeal, granola, muesli, tortilla, cake, cookie, cookies, biscuit, cracker, gnocchi, dumpling, pancake, waffle, muffin, batter, soba, teriyaki, hoisin, gravy, stock cube",
    except:
      `(?:${FLOUR_PLANTS}) (?:flour )?(?:flour|pasta|noodle|spaghetti|macaroni|penne|fusilli|vermicelli|cracker|tortilla|cake)|spaghetti squash|tortilla chip|buckwheat|(?:root|ginger) beer`,
    without: "gluten free",
  },
);
const PEANUT = food("peanut, peanutbutter, groundnut, monkey nut, satay, nut", {
  maybe: "praline, nougat, granola", except: "(?:brazil|pine|tiger|pecan|cashew|macadamia) nut", without: "nut free|peanut free",
});
const TREE_NUTS = food("nut, *nut, peanutbutter, almond, walnut, cashew, pecan, pistachio, macadamia, marzipan, praline, frangipane, nougat, nutella, gianduja, amaretti, amaretto", {
  maybe: "pesto, granola, muesli",
  except: "(?:coco|chest|dough|do|butter)nut|(?:pine|tiger) nut",
  without: "nut free",
});
const SOY = food("soy, soya, soybean, tofu, tempeh, miso, edamame, shoyu, tamari, teriyaki, hoisin, natto, bean curd, ponzu", {
  maybe: "vegetable protein", without: "soy free|soya free",
});
const CELERY = food("celery, celeriac, mirepoix", { maybe: "stock, broth, bouillon", without: "celery free" });
const MUSTARD = food("mustard, dijon, piccalilli", { maybe: "mayonnaise, mayo, vinaigrette, dressing", without: "mustard free" });
const SESAME = food("sesame, tahini, hummus, houmous, halva, za atar, zaatar, gomasio, dukkah", { maybe: "falafel", without: "sesame free" });
const SULPHITES = food("sulphite, sulfite, wine", { maybe: "dried fruit, dried apricot, raisin, sultana, cider, vinegar", without: "(?:sulphite|sulfite) free" });
const LUPIN = food("lupin, lupine, lupini", { without: "lupin free" });
const ALCOHOL = food("alcohol, wine, beer, ale, lager, cider, rum, vodka, whisky, whiskey, bourbon, brandy, cognac, sherry, marsala, champagne, prosecco, gin, tequila, sake, mirin, liqueur, amaretto", {
  except: "(?:rice )?(?:wine|cider|sherry|champagne) vinegar|(?:root|ginger) beer", without: "alcohol free|non alcoholic",
});

/** Words that *bread, *wheat, *fish and *nut must not match by their ending. */
const OTHER_ENDINGS = new Set(["buckwheat", "coconut", "chestnut", "doughnut", "donut", "butternut", "shellfish", "crayfish", "crawfish", "cuttlefish"]);

interface Diet {
  label: string;
  /** How people write it. Source of a RegExp. */
  asked: string;
  avoid: Food[];
}

const DIETS: Diet[] = [
  { label: "vegan", asked: "vegan\\p{L}*|plant[- ]based", avoid: [MEAT, FISH, CRUSTACEANS, MOLLUSCS, DAIRY, EGG, HONEY] },
  { label: "vegetarian", asked: "(?:(?:lacto|ovo)[- ]*)*vegetari[aá]n\\p{L}*|veggie", avoid: [MEAT, FISH, CRUSTACEANS, MOLLUSCS] },
  { label: "pescatarian", asked: "pes[ck][ae]tarian", avoid: [MEAT] },
  { label: "gluten-free", asked: "gluten|wheat|co?eliacs?", avoid: [GLUTEN] },
  { label: "lactose-free", asked: "lactose", avoid: [LACTOSE] },
  { label: "dairy-free", asked: "dairy|milk|casein", avoid: [DAIRY] },
  { label: "nut-free", asked: "(?:tree[- ]?)?nuts?|almonds?|walnuts?|cashews?|pecans?|hazelnuts?|pistachios?|macadamias?", avoid: [TREE_NUTS, PEANUT] },
  { label: "peanut-free", asked: "peanuts?|groundnuts?", avoid: [PEANUT] },
  { label: "egg-free", asked: "eggs?|eggless", avoid: [EGG] },
  { label: "fish-free", asked: "fish|seafood", avoid: [FISH] },
  { label: "crustacean-free", asked: "shellfish|seafood|crustaceans?|shrimps?|prawns?|crabs?|lobsters?", avoid: [CRUSTACEANS] },
  { label: "mollusc-free", asked: "shellfish|seafood|mollus[ck]s?|mussels?|oysters?|clams?|squid", avoid: [MOLLUSCS] },
  { label: "soy-free", asked: "soya?|soya?[- ]?beans?", avoid: [SOY] },
  { label: "celery-free", asked: "celery|celeriac", avoid: [CELERY] },
  { label: "mustard-free", asked: "mustard", avoid: [MUSTARD] },
  { label: "sesame-free", asked: "sesame", avoid: [SESAME] },
  { label: "sulphite-free", asked: "sul(?:ph|f)ites?", avoid: [SULPHITES] },
  { label: "lupin-free", asked: "lupine?", avoid: [LUPIN] },
  { label: "meat-free", asked: "meat|meatless", avoid: [MEAT] },
  { label: "pork-free", asked: "pork", avoid: [PORK] },
  { label: "alcohol-free", asked: "alcohol", avoid: [ALCOHOL] },
  { label: "honey-free", asked: "honey", avoid: [HONEY] },
  { label: "halal", asked: "halal", avoid: [PORK, ALCOHOL] },
  { label: "kosher", asked: "kosher", avoid: [PORK, CRUSTACEANS, MOLLUSCS] },
];

const asWord = (source: string, flags = "iu") => new RegExp(`(?<!\\p{L})(?:${source})(?=free|(?!\\p{L}))`, flags); // also "nutfree"
const ASKED = DIETS.map((diet) => ({ diet, one: asWord(diet.asked), every: asWord(diet.asked, "giu") }));

/** Words that say how strict a restriction is, not what it is about. */
const FILLER = asWord(
  "free|from|allerg(?:y|ies|ic)|intoleran(?:t|ce|ces)|diets?|disease|severe(?:ly)?|strict(?:ly)?|serious|mild|very|please|only|foods?|friendly|products?|" +
    "no|not|non|never|none|without|avoid(?:ing)?|cannot|(?:ca|do|does|are|is)n['’]?t|can|do|does|eats?|eating|have|has|am|i['’]?m|i|we|my|is|are|to|of|" +
    "in|a|an|the|any|all|it|ok|okay|fine|allowed|containing|contains?",
  "giu",
);

interface DietReading {
  diets: Diet[];
  /** What the user said is fine: "(coconut is ok)". */
  allowed: string[];
  /** What this list knows nothing about. */
  unknown: string[];
}

/** Read what the user typed. Only a clause that plainly ends in "ok" is no restriction; in doubt it is checked. */
function readDiet(text: string): DietReading {
  const diets = new Set<Diet>();
  const allowed: string[] = [];
  const unknown: string[] = [];
  // "Everything except nuts is ok" turns the meaning around, so then nothing counts as allowed.
  const plain = !/\b(?:except|apart|other than|only|all|any\w*|every\w*)\b/i.test(text);
  for (const clause of text.split(/[,;.:()/&+]|(?<!\p{L})(?:and|or|but|plus|with|although|except)(?!\p{L})/iu)) {
    const fine = /^(.*?)\s*(?:\b(?:is|are|it's|its)\s+)?\b(?:ok|okay|fine|allowed)\s*$/i.exec(clause);
    if (plain && fine?.[1].trim() && !/\b(?:no|not|non|never|none|without|avoid\w*|free|allerg\w*|intoleran\w*|cannot)\b|n['’]?t\b/i.test(clause)) {
      allowed.push(fine[1].trim());
      continue;
    }
    let rest = clause.replace(/\b(?:non|not)[- ](?:an? )?(?:vegan|vegetarian)\b/gi, " ");
    const known = ASKED.filter(({ one }) => one.test(rest));
    for (const { diet, every } of known) {
      diets.add(diet);
      rest = rest.replace(every, " ");
    }
    rest = rest.replace(FILLER, " ").replace(/\s+/g, " ").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    if (/\p{L}/u.test(rest)) unknown.push(rest);
  }
  return { diets: DIETS.filter((diet) => diets.has(diet)), allowed, unknown };
}

export interface DietConflict {
  ingredient: string;
  /** Our word for it, never the model's, so it is safe to put in a prompt. */
  food: string;
  label: string;
  /** False for products that only often contain it. */
  sure: boolean;
}

/** "Bean and cheese burrito" -> bean, cheese burrito. Each part is judged alone, so an exception cannot cover the next. */
function parts(ingredient: string): string[] {
  return ingredient
    .replace(/\bhalf[- ](?:and|&|n)[- ]half\b/gi, "cream")
    .replace(/[,(]\s*((?:\p{L}+[- ]free|vegan|plant[- ]based)\s*)(?=$|[,;)])/giu, " $1") // "flour (gluten-free)"
    .split(/[,;()/&+]|\b(?:and|or|with|plus)\b/i)
    .map(normalize)
    .filter((part) => part.trim());
}

function findTerm(part: string, terms: string[]): string | undefined {
  for (const term of terms) {
    if (part.includes(term)) return term.trim();
  }
  return undefined;
}

const ENDINGS = ["bread", "wheat", "fish", "nut"];

function findFood(part: string, item: Food): { food: string; sure: boolean } | undefined {
  if (item.without?.test(part)) return undefined;
  const rest = item.except ? part.replace(item.except, "") : part;
  const sure = findTerm(rest, item.sure);
  if (sure) return { food: sure, sure: true };
  for (const ending of ENDINGS) {
    if (item.sure.includes(` *${ending} `) && rest.split(" ").some((w) => w.endsWith(ending) && !OTHER_ENDINGS.has(w))) return { food: ending, sure: true };
  }
  const maybe = findTerm(rest, item.maybe);
  return maybe ? { food: maybe, sure: false } : undefined;
}

/** At most one conflict per ingredient and diet, a sure one before a possible one. */
export function findDietConflicts(diet: string, ingredients: string[]): DietConflict[] {
  const { diets } = readDiet(diet);
  return ingredients.flatMap((ingredient) => {
    const names = parts(ingredient);
    return diets.flatMap(({ label, avoid }) => {
      const hits = names.flatMap((name) => avoid.flatMap((item) => findFood(name, item) ?? []));
      const hit = hits.find(({ sure }) => sure) ?? hits[0];
      return hit ? [{ ingredient, label, ...hit }] : [];
    });
  });
}

/** The conflicts in words for the user, one per ingredient and diet. */
export function dietWarnings(diet: string, ingredients: string[]): string[] {
  return findDietConflicts(diet, ingredients).map(({ ingredient, label, sure }) => `"${ingredient}" ${sure ? "does not look" : "may not be"} ${label}.`);
}

const quoted = (texts: string[]) => texts.map((text) => `"${text}"`).join(", ");

/** What the diet check did and did not do. Shown with every answer to a request with a diet. */
export function dietNotice(diet: string | undefined): string | undefined {
  if (!diet) return undefined;
  const { diets, allowed, unknown } = readDiet(diet);
  const text: string[] = [];
  if (diets.length > 0) {
    text.push(`Ingredient names were checked for obvious conflicts only: ${diets.map(({ label }) => label).join(", ")}.`);
    if (unknown.length > 0) text.push(`Not checked at all: ${quoted(unknown)}.`);
  } else {
    text.push(unknown.length > 0 ? `Nothing was checked: this app has no list for ${quoted(unknown)}.` : "Nothing was checked.");
  }
  if (allowed.length > 0) text.push(`No separate check for what you said is fine: ${quoted(allowed)}.`);
  if (diets.length > 0) text.push("No warning does not mean a recipe is safe.");
  text.push("This check does not replace reading labels: with an allergy, check every ingredient yourself.");
  return text.join(" ");
}
