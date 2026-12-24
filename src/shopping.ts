import type { CheckedRecipe } from "./check.js";
import { ingredientKey } from "./ingredients.js";

// Used by the CLI and, as a module, by the page. Nothing here may depend on Node.

export interface ShoppingItem {
  name: string;
  /** "3 tbsp", or "200 g + 1 cup" when the amounts cannot be added. Empty if the recipes gave none. */
  amount: string;
}

export interface ShoppingList {
  buy: ShoppingItem[];
  /** The model and the user's list disagree about these, so only a look into the kitchen can tell. */
  check: ShoppingItem[];
}

// ---------- Units ----------

export const rounded = (value: number) => String(Math.round(value * 100) / 100);
const upTo = (limit: number, small: string, big: string) => (n: number) =>
  n >= limit ? `${rounded(n / limit)} ${big}` : `${rounded(n)} ${small}`;

/** Units in one family are added together. Everything is counted in the family's smallest unit. */
export interface Family {
  units: Record<string, number>;
  format: (total: number) => string;
  /** Chopping changes how much fits in a cup, but not what 200 g or 2 pieces are. */
  keepsPreparation?: boolean;
  /** Fractions of the smallest unit cannot be weighed or measured. */
  metric?: boolean;
}

const counted = (one: string, many: string, ...aliases: string[]): Family => ({
  units: Object.fromEntries([one, many, ...aliases].map((name) => [name, 1])),
  format: (n) => `${rounded(n)} ${n > 1 ? many : one}`,
});

export const PIECES: Family = { units: { pc: 1, pcs: 1, piece: 1, pieces: 1 }, format: rounded };

const FAMILIES: Family[] = [
  PIECES,
  { units: { g: 1, gram: 1, grams: 1, kg: 1000, kilogram: 1000, kilograms: 1000 }, format: upTo(1000, "g", "kg"), metric: true },
  { units: { oz: 1, ounce: 1, ounces: 1, lb: 16, lbs: 16, pound: 16, pounds: 16 }, format: upTo(16, "oz", "lb") },
  {
    units: { ml: 1, milliliter: 1, milliliters: 1, millilitre: 1, millilitres: 1, cl: 10, dl: 100, l: 1000, liter: 1000, liters: 1000, litre: 1000, litres: 1000 },
    format: upTo(1000, "ml", "l"),
    metric: true,
    keepsPreparation: true,
  },
  {
    units: { tsp: 1, tsps: 1, teaspoon: 1, teaspoons: 1, tbsp: 3, tbsps: 3, tablespoon: 3, tablespoons: 3 },
    format: (n) => {
      const total = Math.round(n * 100) / 100;
      const spoons = Math.floor(total / 3);
      const rest = total - spoons * 3;
      return [spoons > 0 ? `${spoons} tbsp` : "", rest >= 0.005 || spoons === 0 ? `${rounded(rest)} tsp` : ""].filter(Boolean).join(" ");
    },
    keepsPreparation: true,
  },
  // A cup is 237 to 250 ml depending on the country, and a can or a clove has no fixed size: only like with like.
  { ...counted("cup", "cups"), keepsPreparation: true },
  counted("clove", "cloves"),
  counted("can", "cans", "tin", "tins"),
  counted("jar", "jars"),
  counted("slice", "slices"),
  counted("bunch", "bunches"),
  counted("sprig", "sprigs"),
  counted("stalk", "stalks"),
  counted("head", "heads"),
  counted("fillet", "fillets"),
  counted("handful", "handfuls"),
  counted("pinch", "pinches"),
];

const PREPARATION = new Set(["finely", "roughly", "thinly", "freshly", "and", "chopped", "sliced", "diced", "minced", "grated", "peeled", "crushed"]);

/** Other notes that are fully understood. Anything else, like "(400 g)" or "plus extra", is not added up. */
const STATE = new Set(["cooked", "uncooked", "raw", "dry", "dried", "fresh", "frozen", "canned", "drained", "melted", "softened"]);

/** Said twice, these still mean the same. "A can" twice does not. */
export const VAGUE = /^(?:to taste|as needed|as required|for (?:serving|garnish|frying)|optional|some)$/i;

interface Amount {
  value: number;
  family: Family;
  /** "400 g, cooked" and "400 g" are not the same amount of chickpeas. */
  note: string;
}

/** "1.500 g" is 1500 g in many countries, so three decimals only count after a zero. */
const NUMBER = /^(?:(\d{1,5})\s+)?(\d{1,2})\/(\d{1,2})(?![\d/])|^(0\.\d{3}|\d{1,5}(?:[.,]\d{1,2})?)(?![\d/]|[.,]\d)/;

/** The number at the start of an amount, and the text after it. */
export function leadingNumber(text: string): { value: number; rest: string } | undefined {
  const plain = text
    .replace(/[¼-¾⅐-⅞]/g, (char) => ` ${char.normalize("NFKC").replace("\u2044", "/")}`)
    .trim();
  const number = NUMBER.exec(plain);
  if (!number) return undefined;
  const [matched, whole, top, bottom, decimal] = number;
  const value = decimal ? Number(decimal.replace(",", ".")) : Number(whole ?? 0) + Number(top) / Number(bottom);
  return Number.isFinite(value) && value > 0 ? { value, rest: plain.slice(matched.length) } : undefined;
}

/** Read an amount that can safely be added to others, or undefined: ranges, "to taste", "2 large", "1,000 g", "1.500 g". */
export function parseAmount(text: string): Amount | undefined {
  const number = leadingNumber(text);
  if (!number) return undefined;
  const { value } = number;
  const rest = /^\s*(\p{L}+)?\.?\s*(?:,\s*([^()]+)|\(([^()]+)\))?$/u.exec(number.rest.toLowerCase());
  if (!rest) return undefined;
  const unit = rest[1];
  const family = unit ? FAMILIES.find(({ units }) => Object.hasOwn(units, unit)) : PIECES;
  if (!family) return undefined;
  const note = (rest[2] ?? rest[3] ?? "").trim();
  const noteWords = note.split(/[\s,]+/).filter(Boolean);
  if (!noteWords.every((word) => PREPARATION.has(word) || STATE.has(word))) return undefined;
  const onlyPreparation = noteWords.every((word) => PREPARATION.has(word));
  return { value: value * (unit ? family.units[unit] : 1), family, note: onlyPreparation && !family.keepsPreparation ? "" : note };
}

/** Add what can be added and put the rest side by side. */
export function addAmounts(quantities: string[]): string {
  const texts = quantities.map((q) => q.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (texts.length === 1) return texts[0]; // nothing to add, so keep the recipe's own words

  const sums: (Amount | string)[] = [];
  for (const text of texts) {
    const amount = parseAmount(text);
    if (!amount) {
      const repeated = VAGUE.test(text) && sums.some((s) => typeof s === "string" && s.toLowerCase() === text.toLowerCase());
      if (!repeated) sums.push(text);
      continue;
    }
    const same = sums.find((s): s is Amount => typeof s !== "string" && s.family === amount.family && s.note === amount.note);
    if (same) same.value += amount.value;
    else sums.push(amount);
  }
  return sums.map((s) => (typeof s === "string" ? s : s.family.format(s.value) + (s.note ? `, ${s.note}` : ""))).join(" + ");
}

// ---------- The list ----------

/** What to buy for these recipes, one line per ingredient. */
export function shoppingList(recipes: Pick<CheckedRecipe, "ingredients">[]): ShoppingList {
  const entries = new Map<string, { name: string; quantities: string[]; buy: boolean }>();
  for (const { name, quantity, inFridge, doubtful } of recipes.flatMap((r) => r.ingredients)) {
    if (inFridge && !doubtful) continue;
    const key = ingredientKey(name);
    const entry = entries.get(key) ?? { name: name.replace(/\s+/g, " ").trim(), quantities: [], buy: false };
    entry.quantities.push(quantity);
    entry.buy ||= !doubtful;
    entries.set(key, entry);
  }
  const all = [...entries.values()];
  const items = (buy: boolean) => all.filter((e) => e.buy === buy).map((e) => ({ name: e.name, amount: addAmounts(e.quantities) }));
  return { buy: items(true), check: items(false) };
}

export function formatItem({ name, amount }: ShoppingItem): string {
  return amount ? `${name}: ${amount}` : name;
}

export function formatShoppingList({ buy, check }: ShoppingList): string {
  const lines = ["Shopping list", ...(buy.length > 0 ? buy.map((item) => `- ${formatItem(item)}`) : ["Nothing to buy."])];
  if (check.length > 0) lines.push("", "Check at home", ...check.map((item) => `- ${formatItem(item)}`));
  return lines.join("\n");
}

/** "1,3" -> [0, 2]; empty or "all" -> every recipe; undefined if it makes no sense. */
export function parseChoice(text: string, count: number): number[] | undefined {
  const all = Array.from({ length: count }, (_, i) => i);
  const parts = text.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (parts.length === 0 || (parts.length === 1 && parts[0] === "all")) return all;
  if (!parts.every((part) => /^\d+$/.test(part) && all.includes(Number(part) - 1))) return undefined;
  return all.filter((i) => parts.some((part) => Number(part) - 1 === i));
}
