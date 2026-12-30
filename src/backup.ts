import type { Note } from "./check.js";
import { isSaved, joinSaved, recipeKey, type SavedRecipe } from "./saved.js";

// Saved recipes as a file that can be read back. Used by the page, so nothing here may depend on Node.

const APP = "recipe-suggester";
const VERSION = 1;

/**
 * Every backup this app writes must fit. `bytes` is above a full localStorage (5 Mi characters of up to 3 bytes), and
 * the limits of one recipe are above the longest answer. `total` only stops adding to a list, never restoring one.
 */
export const BACKUP_LIMITS = { bytes: 20_000_000, total: 1000, recipeLength: 500_000, listLength: 5000 };

/** Its message is written for the person who chose the file. */
export class BackupError extends Error {}

export function backupText(items: SavedRecipe[]): string {
  return JSON.stringify({ app: APP, version: VERSION, exportedAt: new Date().toISOString(), recipes: items });
}

export interface Backup {
  /** Without repetitions. */
  items: SavedRecipe[];
  repeated: number;
  unreadable: number;
}

const NOTE_KINDS: ReadonlySet<string> = new Set<Note["kind"]>(["time", "servings", "diet", "fridge"]);

/** Only the known fields of an entry, or undefined if it is not a recipe this app could have saved. */
function readEntry(value: unknown): SavedRecipe | undefined {
  if (!isSaved(value)) return undefined;
  const { recipe, servings, savedAt } = value;
  const lists = [recipe.ingredients, recipe.steps, recipe.notes, value.diets];
  if (lists.some((list) => list.length > BACKUP_LIMITS.listLength)) return undefined;
  // Dropping a note nobody understands could hide a warning.
  if (!recipe.notes.every(({ kind }) => NOTE_KINDS.has(kind))) return undefined;
  const entry: SavedRecipe = {
    recipe: {
      title: recipe.title,
      servings: recipe.servings,
      estimatedCookTimeMinutes: recipe.estimatedCookTimeMinutes,
      ingredients: recipe.ingredients.map(({ name, quantity, inFridge, doubtful }) => ({ name, quantity, inFridge, ...(doubtful ? { doubtful } : {}) })),
      steps: recipe.steps,
      notes: recipe.notes.map(({ kind, text }) => ({ kind, text })),
    },
    diets: value.diets,
    servings,
    savedAt: new Date(savedAt).toISOString(),
  };
  return JSON.stringify(entry).length <= BACKUP_LIMITS.recipeLength ? entry : undefined;
}

/** Throws a BackupError if this is not a backup. Single entries that cannot be read are only counted. */
export function readBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError(
      text.startsWith("Saved recipes")
        ? "This is the text export, which is only for reading. Choose the backup file, which ends in .json."
        : "This file is damaged or is not a backup of saved recipes.",
    );
  }
  const { app, version, recipes } = (data ?? {}) as Record<string, unknown>;
  if (app !== APP || !Number.isInteger(version) || !Array.isArray(recipes)) {
    throw new BackupError("This file is not a backup of saved recipes.");
  }
  if ((version as number) > VERSION) throw new BackupError("This backup was made by a newer version of the app.");

  const items = new Map<string, SavedRecipe>();
  let repeated = 0;
  let unreadable = 0;
  for (const value of recipes) {
    const entry = readEntry(value);
    if (!entry) {
      unreadable++;
      continue;
    }
    const key = recipeKey(entry.recipe);
    const same = items.get(key);
    if (same) repeated++;
    items.set(key, same ? joinSaved(same, entry) : entry);
  }
  return { items: [...items.values()], repeated, unreadable };
}

// ---------- Import and undo ----------

const newestFirst = (a: SavedRecipe, b: SavedRecipe) => Date.parse(b.savedAt) - Date.parse(a.savedAt);

/** What an import did, so that it can be undone. */
export interface ImportResult {
  items: SavedRecipe[];
  added: SavedRecipe[];
  /** Were saved already and stayed. `after` differs from `before` if the file knew another diet or warning. */
  kept: { before: SavedRecipe; after: SavedRecipe }[];
  /** Only when replacing. */
  removed: SavedRecipe[];
}

/**
 * Add a backup to the saved recipes, or put it in their place. A recipe in both stays as it is saved, with every diet
 * and warning of both, so importing can never make a warning disappear.
 */
export function importInto(current: SavedRecipe[], imported: SavedRecipe[], replace: boolean): ImportResult {
  const files = new Map(imported.map((item) => [recipeKey(item.recipe), item]));
  const kept: ImportResult["kept"] = [];
  const removed: SavedRecipe[] = [];
  const items: SavedRecipe[] = [];
  for (const before of current) {
    const key = recipeKey(before.recipe);
    const file = files.get(key);
    if (file) {
      const after = joinSaved(before, file);
      kept.push({ before, after });
      items.push(after);
      files.delete(key);
    } else if (replace) removed.push(before);
    else items.push(before);
  }
  const added = [...files.values()];
  return { items: [...items, ...added].sort(newestFirst), added, kept, removed };
}

/**
 * Take an import back. `current` may have changed since: a recipe that is no longer as the import left it was changed
 * or saved by hand, so it stays, and a removed one that was saved again is joined with the old copy.
 */
export function undoImport(current: SavedRecipe[], { added, kept, removed }: Omit<ImportResult, "items">): SavedRecipe[] {
  const all = new Map(current.map((item) => [recipeKey(item.recipe), item]));
  const untouched = (key: string, left: SavedRecipe) => JSON.stringify(all.get(key)) === JSON.stringify(left);
  for (const item of added) {
    const key = recipeKey(item.recipe);
    if (untouched(key, item)) all.delete(key);
  }
  for (const { before, after } of kept) {
    const key = recipeKey(before.recipe);
    if (untouched(key, after)) all.set(key, before);
  }
  for (const old of removed) {
    const key = recipeKey(old.recipe);
    const again = all.get(key);
    all.set(key, again ? joinSaved(again, old) : old);
  }
  return [...all.values()].sort(newestFirst);
}
