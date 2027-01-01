// Comparing ingredient names. Also served to the page, so nothing here may depend on Node.

/** Split typed text into ingredients; people separate them with commas, semicolons or new lines. */
export function splitIngredients(text: string): string[] {
  return text.split(/[,;\r\n]/);
}

/**
 * Words whose plural only adds an "s", although it looks like "berries", "tomatoes" or "peaches". "Veggie" is left out on
 * purpose: "veggies" are vegetables, while the diet check reads "veggie" as "without meat".
 */
const ONLY_ADD_S = new Set([
  "brie", "brownie", "cookie", "hoagie", "krispie", "pie", "potpie", "smoothie", "sweetie", "toastie", "weenie",
  "aloe", "roe", "sloe",
  "brioche", "ceviche", "ganache", "quiche",
  "bouillabaisse", "mousse", "wrasse",
  "glaze", "maize",
]);

/** The result is only for comparing: "asparagus" becomes "asparagu", every time. */
function singular(word: string): string {
  if (word === "geese") return "goose";
  if (word.endsWith("s") && ONLY_ADD_S.has(word.slice(0, -1))) return word.slice(0, -1);
  return word
    .replace(/(lea|loa|hal|cal)ves$/, "$1f")
    .replace(/([^aeo]u)ses$/, "$1") // octopuses
    .replace(/ies$/, "y")
    .replace(/oes$/, "o")
    .replace(/(ch|sh|x|ss|z)es$/, "$1")
    .replace(/([^s])s$/, "$1")
    .replace(/^chill?(i|y|e|ie)$/, "chili");
}

/** Lower-case words without accents and plural endings: "Jalapeños, 2 large tomatoes" -> jalapeno, large, tomato. */
export function words(text: string): string[] {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .map(singular);
}

/** Words that do not change what you buy. "Chopped" and "minced" do: chopped tomatoes, minced beef. */
const DETAILS = new Set(["large", "medium", "small", "finely", "freshly", "roughly", "thinly", "grated", "shredded", "peeled"]);

/** Two names with the same key are the same ingredient. Strict on purpose: "rice" is not "brown rice". */
export function ingredientKey(name: string): string {
  const all = words(name);
  const main = all.filter((word) => !DETAILS.has(word));
  return (main.length > 0 ? main : all).join(" ") || name.trim().toLowerCase();
}

/** Plants whose "milk" or "butter" has nothing to do with milk or butter. */
const PLANTS = ["almond", "cashew", "cocoa", "coconut", "hazelnut", "hemp", "nut", "oat", "peanut", "rice", "soy", "soya", "walnut"];
const DAIRY_LIKE = new Set(["milk", "butter", "cream", "cheese", "yogurt", "yoghurt"]);

/** "coconut milk", "peanut butter". */
function isPlantBased(nameWords: string[]): boolean {
  return nameWords.some((w) => DAIRY_LIKE.has(w)) && nameWords.some((w) => PLANTS.includes(w));
}

/** Having the plant does not mean having these: rice and rice vinegar, chicken and chicken stock. */
const PRODUCTS = new Set(["oil", "vinegar", "stock", "broth", "paste", "sauce", "flour", "noodle", "syrup", "milk", "butter", "cream"]);

function productWords(nameWords: string[]): string {
  const plantBased = isPlantBased(nameWords);
  return nameWords.filter((w) => PRODUCTS.has(w) || (plantBased && PLANTS.includes(w))).sort().join(" ");
}

/** Could the user mean this with something they listed? "rice" covers "cooked rice", "cheddar cheese" covers "cheese". */
export function isListed(name: string, listed: string[]): boolean {
  const wanted = words(name);
  return listed.some((item) => {
    if (ingredientKey(item) === ingredientKey(name)) return true;
    const have = words(item);
    if (have.length === 0 || wanted.length === 0) return false;
    if (productWords(have) !== productWords(wanted)) return false;
    return have.every((w) => wanted.includes(w)) || wanted.every((w) => have.includes(w));
  });
}
