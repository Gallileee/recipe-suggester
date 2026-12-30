import { BACKUP_LIMITS, BackupError, backupText, importInto, readBackup, undoImport } from "/backup.js";
import { dietNotice } from "/diet.js";
import { countFridge, leastMissingFirst, markFridge } from "/fridge.js";
import { splitIngredients } from "/ingredients.js";
import { exportText, joinDiets, joinSaved, matches, readSaved, recheck, recipeKey, SAVED_KEY, updateSaved } from "/saved.js";
import { canScale, MAX_SERVINGS, scaleNotice, scaleRecipe } from "/scale.js";
import { formatItem, formatShoppingList, shoppingList } from "/shopping.js";

const form = document.getElementById("form");
const statusEl = document.getElementById("status");
const results = document.getElementById("results");
const dietNotices = document.getElementById("diet-notice");
const button = document.getElementById("submit");
const cancelButton = document.getElementById("cancel");

// Recipes come from a model, so they are only ever added as text, never as HTML.
function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function mark(ingredient) {
  if (ingredient.doubtful) return ingredient.inFridge ? ", check that you have it" : ", missing, but on your list";
  return ingredient.inFridge ? "" : ", missing";
}

function renderNotes(notes) {
  const list = el("ul", "notes");
  list.setAttribute("aria-label", "Does not match your request or could not be checked");
  for (const note of notes) list.append(el("li", "", note.text));
  return list;
}

const shopping = {
  section: document.getElementById("shopping"),
  hint: document.getElementById("shopping-hint"),
  items: document.getElementById("shopping-items"),
  actions: document.getElementById("shopping-actions"),
  status: document.getElementById("shopping-status"),
};
let currentList;

function itemList(items) {
  const list = el("ul", "items");
  for (const item of items) list.append(el("li", "", formatItem(item)));
  return list;
}

/** Show the list for the chosen recipes. */
function renderShopping(chosen) {
  currentList = shoppingList(chosen);
  const { buy, check } = currentList;
  const empty = buy.length + check.length === 0;
  shopping.section.hidden = false;
  shopping.status.textContent = "";
  shopping.actions.hidden = empty;
  shopping.hint.textContent =
    chosen.length === 0 ? "Choose at least one recipe above to list what you need to buy."
    : buy.length === 0 ? "Nothing to buy."
    : `Missing for: ${chosen.map((r) => r.title).join(", ")}`;
  shopping.items.replaceChildren(
    ...(buy.length > 0 ? [itemList(buy)] : []),
    ...(check.length > 0 ? [el("h3", "", "Check at home"), itemList(check)] : []),
  );
}

document.getElementById("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(formatShoppingList(currentList));
    shopping.status.textContent = "Copied.";
  } catch {
    // Browsers only allow copying on localhost and https.
    getSelection().selectAllChildren(shopping.items);
    shopping.status.textContent = "The browser did not allow copying. The list is selected. Press Ctrl+C (Cmd+C on a Mac).";
  }
});

document.getElementById("print").addEventListener("click", () => {
  document.body.classList.add("print-list");
  window.print();
});
window.addEventListener("afterprint", () => document.body.classList.remove("print-list"));

// ---------- Recipes on the page ----------

/**
 * A recipe as it was answered, and the diets it was asked for. It is never changed: what a card shows is worked out
 * from it each time, so a warning cannot get lost on the way.
 * @typedef {{ recipe: object, diets: string[], savedAt?: string }} Source
 */

const dietField = form.elements.namedItem("dietary");
const currentDiet = () => dietField.value.trim();

/** By recipeKey, so the same recipe among the results and the saved ones is one recipe. */
const chosenServings = new Map();
/** Recipes on the shopping list. They stay on the page when a new search replaces the others. */
const chosen = new Map();
/** The last answer and the recipes kept from before it. */
let shownResults = [];
let saved = [];
let savedKeys = new Set();

function setSaved(items) {
  saved = items;
  savedKeys = new Set(items.map((item) => recipeKey(item.recipe)));
}

const servingsOf = (key, recipe) => chosenServings.get(key) ?? recipe.servings;

/**
 * The diets and diet warnings of recipes that are or were saved or on the shopping list. This only grows, so whichever
 * copy of a recipe is shown or stored next cannot know less than an earlier one.
 */
const known = new Map();

function learn(key, { recipe, diets }) {
  const facts = { recipe: { notes: recipe.notes.filter(({ kind }) => kind === "diet") }, diets };
  known.set(key, known.has(key) ? joinSaved(known.get(key), facts) : facts);
}

const withKnown = (key, source) => (known.has(key) ? joinSaved(source, known.get(key)) : source);

function shownRecipe(key, source) {
  const { recipe, diets } = withKnown(key, source);
  const listed = isSaved(key) ? comparedWith() : [];
  const marked = listed.length > 0 ? markFridge(recipe, listed) : recipe;
  return recheck(scaleRecipe(marked, servingsOf(key, recipe)), [...diets, currentDiet()]);
}

/** What to run when servings, the diet or the saved recipes change. The cards stay, so the focus does too. */
const resultCards = new Map();
const savedCards = new Map();

function refresh() {
  for (const update of [...resultCards.values(), ...savedCards.values()]) update();
  renderDietNotices();
  const keys = new Set([...shownResults, ...saved.map((item) => recipeKey(item.recipe))]); // in the order of the page
  const list = [...keys].filter((key) => chosen.has(key)).map((key) => shownRecipe(key, chosen.get(key)));
  if (shownResults.length > 0 || list.length > 0) renderShopping(list);
  else shopping.section.hidden = true;
}

function actionButton(text, label, onClick) {
  const button = el("button", "secondary", text);
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.addEventListener("click", onClick);
  return button;
}

function renderChoice(key, source) {
  const label = el("label", "choice");
  const box = el("input");
  box.type = "checkbox";
  box.setAttribute("aria-label", `Add to the shopping list: ${source.recipe.title}`);
  box.addEventListener("change", () => {
    if (box.checked) {
      learn(key, source);
      chosen.set(key, source);
    } else chosen.delete(key);
    refresh();
  });
  label.append(box, "Add to the shopping list");
  return { label, box };
}

function setServings(key, servings) {
  chosenServings.set(key, servings);
  if (isSaved(key)) {
    changeSaved((items) => items.map((item) => (recipeKey(item.recipe) === key ? { ...item, servings } : item)));
  }
  refresh();
}

function renderStepper(key, { recipe }) {
  const group = el("div", "stepper");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", `Servings: ${recipe.title}`);
  const step = (by) => () => {
    const next = servingsOf(key, recipe) + by;
    if (next >= 1 && next <= MAX_SERVINGS) setServings(key, next);
  };
  const fewer = actionButton("\u2212", "Fewer servings", step(-1));
  const more = actionButton("+", "More servings", step(1));
  const count = el("output");
  group.append(fewer, count, more);
  return {
    group,
    update(servings) {
      count.textContent = `${servings} ${servings === 1 ? "serving" : "servings"}`;
      // Not `disabled`, which would throw a keyboard user out of the button.
      fewer.setAttribute("aria-disabled", String(servings <= 1));
      more.setAttribute("aria-disabled", String(servings >= MAX_SERVINGS));
    },
  };
}

/** One card. Returns the element and the function that brings it up to date. */
function renderCard(key, source, { heading, collapsed = false }) {
  const card = el("article");
  const meta = el("p", "meta");
  const warnings = el("div");
  const scaled = el("p", "scaled");
  const ingredients = el("ul", "ing");
  const steps = el("ol");
  for (const s of source.recipe.steps) steps.append(el("li", "", s));
  const stepper = canScale(source.recipe) ? renderStepper(key, source) : undefined;
  const { label, box } = renderChoice(key, source);
  const save = actionButton("", "", () => (isSaved(key) ? remove(key) : add(key, source)));

  const sub = `h${Number(heading[1]) + 1}`;
  const top = el("div", "card-row");
  top.append(el(sub, "", "Ingredients"), ...(stepper ? [stepper.group] : []));
  const body = collapsed ? el("details") : el("div");
  if (collapsed) body.append(el("summary", "", "Ingredients and steps"));
  body.append(top, scaled, ingredients, el(sub, "", "Steps"), steps);
  const bottom = el("div", "card-row card-actions");
  bottom.append(label, save);
  card.append(el(heading, "", source.recipe.title), meta, warnings, body, bottom);

  function update() {
    const recipe = shownRecipe(key, source);
    const { missing, doubtful } = countFridge(recipe);
    meta.textContent =
      `About ${recipe.estimatedCookTimeMinutes} min, serves ${recipe.servings}, ${missing || "no"} missing ${missing === 1 ? "ingredient" : "ingredients"}` +
      (doubtful > 0 ? `, ${doubtful} to check` : "") +
      (source.savedAt ? `, saved ${new Date(source.savedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : "");
    warnings.replaceChildren(...(recipe.notes.length > 0 ? [renderNotes(recipe.notes)] : []));
    scaled.textContent = scaleNotice(source.recipe.servings, recipe.servings) ?? "";
    ingredients.replaceChildren(
      ...recipe.ingredients.map((i) => el("li", i.inFridge ? "" : "missing", `${i.name} (${i.quantity})${mark(i)}`)),
    );
    stepper?.update(recipe.servings);
    box.checked = chosen.has(key);
    save.textContent = isSaved(key) ? (collapsed ? "Delete" : "Remove from saved") : "Save recipe";
    save.setAttribute("aria-label", `${save.textContent}: ${recipe.title}`);
  }
  update();
  return { card, update };
}

function render(recipes, diet) {
  for (const step of undoSteps) step.searched = true;
  const sources = new Map(recipes.map((recipe) => [recipeKey(recipe), { recipe, diets: diet ? [diet] : [] }]));
  for (const [key, source] of sources) {
    if (known.has(key)) learn(key, source);
    // The same recipe again replaces the old copy: its notes are about this request.
    if (chosen.has(key)) chosen.set(key, source);
  }
  // A saved copy must know every diet the recipe was asked for.
  const outdated = (item) => diet && sources.has(recipeKey(item.recipe)) && !item.diets.includes(diet);
  if (saved.some(outdated)) changeSaved((items) => items.map((item) => (outdated(item) ? { ...item, diets: [...item.diets, diet] } : item)));

  const kept = [...chosen].filter(([key]) => !sources.has(key) && !isSaved(key));
  shownResults = [...sources.keys(), ...kept.map(([key]) => key)];
  results.replaceChildren();
  resultCards.clear();
  for (const [key, source] of [...sources, ...kept]) {
    if (key === kept[0]?.[0]) {
      results.append(
        el("h2", "", "Still on your shopping list"),
        el("p", "hint", "From an earlier search, so checked against that request, not this one. Only the dietary restriction is checked against both."),
      );
    }
    const { card, update } = renderCard(key, source, { heading: "h2" });
    results.append(card);
    resultCards.set(key, update);
  }
  renderSaved();
  refresh();
}

// ---------- Saved recipes ----------

const savedUi = {
  heading: document.getElementById("saved-title"),
  link: document.getElementById("saved-link"),
  hint: document.getElementById("saved-hint"),
  tools: document.getElementById("saved-tools"),
  compare: document.getElementById("saved-compare"),
  files: document.getElementById("saved-files"),
  search: document.getElementById("saved-search"),
  list: document.getElementById("saved-list"),
  more: document.getElementById("saved-more"),
  diet: document.getElementById("saved-diet"),
  error: document.getElementById("saved-error"),
  undo: document.getElementById("undo"),
  undoText: document.getElementById("undo-text"),
};
let unreadable = 0;
/**
 * What can be undone, the latest last. Deleting several in a row is one step, so that deleting two quickly loses
 * neither. An import is a step of its own.
 */
let undoSteps = [];

const isSaved = (key) => savedKeys.has(key);

function loadSaved() {
  try {
    const stored = readSaved(localStorage);
    setSaved(stored.items);
    unreadable = stored.unreadable;
  } catch {
    setSaved([]); // blocked by the browser; saving says so
  }
  for (const item of saved) {
    learn(recipeKey(item.recipe), item);
    chosenServings.set(recipeKey(item.recipe), item.servings);
  }
}

/** Returns false, and says so, when the browser refuses. */
function changeSaved(change) {
  try {
    setSaved(updateSaved(localStorage, change));
    for (const item of saved) learn(recipeKey(item.recipe), item);
    savedUi.error.textContent = "";
    return true;
  } catch {
    savedUi.error.textContent = "The change was not saved: this browser does not allow storing data, or its storage is full.";
    return false;
  }
}

function add(key, { recipe, diets }) {
  const item = withKnown(key, {
    recipe,
    diets: [...new Set([...diets, currentDiet()])].filter(Boolean),
    servings: servingsOf(key, recipe),
    savedAt: new Date().toISOString(),
  });
  const save = (items) => {
    const current = items.find((i) => recipeKey(i.recipe) === key); // saved by another tab
    return [current ? joinSaved(item, current) : item, ...items.filter((i) => i !== current)];
  };
  if (!changeSaved(save)) return;
  // Saved by hand now, so no undo may bring back or take away this recipe.
  for (const step of undoSteps) {
    step.removed = step.removed.filter((d) => recipeKey(d.item.recipe) !== key);
    if (step.result) step.result.added = step.result.added.filter((i) => recipeKey(i.recipe) !== key);
  }
  undoSteps = undoSteps.filter((step) => step.result || step.removed.length > 0);
  renderSaved();
  refresh();
}

function remove(key) {
  const item = saved.find((i) => recipeKey(i.recipe) === key);
  if (!changeSaved((items) => items.filter((i) => recipeKey(i.recipe) !== key))) return;
  if (!undoSteps.at(-1) || undoSteps.at(-1).result) undoSteps.push({ removed: [] });
  undoSteps.at(-1).removed.push({ item, onList: chosen.has(key) });
  const inSaved = savedUi.list.contains(document.activeElement);
  renderSaved();
  refresh();
  if (inSaved) savedUi.heading.focus(); // the button is gone; Undo is the next stop
}

/** The recipes of an undone step, which may know diets they were not deleted with. */
const latest = (item) => withKnown(recipeKey(item.recipe), item);

document.getElementById("undo-button").addEventListener("click", () => {
  const step = undoSteps.at(-1);
  const added = step.result?.added ?? [];
  const kept = (step.result?.kept ?? []).map(({ before, after }) => ({ before: step.searched ? latest(before) : before, after }));
  const removed = step.removed.map(({ item }) => latest(item));
  // The diets of the wrong file go too, unless there was a search since: it may have asked for one of them.
  const facts = new Map(known);
  if (step.known && !step.searched) {
    for (const [key, before] of step.known) {
      if (before) known.set(key, before);
      else known.delete(key);
    }
  }
  if (!changeSaved((items) => undoImport(items, { added, kept, removed }))) {
    for (const [key, fact] of facts) known.set(key, fact);
    return;
  }
  undoSteps.pop();
  for (const { item, onList } of step.removed) if (onList) chosen.set(recipeKey(item.recipe), item);
  renderSaved();
  refresh();
  savedUi.heading.focus();
});

document.getElementById("undo-dismiss").addEventListener("click", () => {
  undoSteps = [];
  renderUndo();
  savedUi.heading.focus();
});

const count = (n) => `${n} ${n === 1 ? "recipe" : "recipes"}`;

function undoText({ result, removed }) {
  if (!result) return removed.length === 1 ? `Deleted "${removed[0].item.recipe.title}".` : `Deleted ${count(removed.length)}.`;
  const added = result.added.length;
  if (removed.length > 0) return `Removed ${count(removed.length)}, added ${added}.`;
  return added > 0 ? `Added ${count(added)}.` : "Updated your saved recipes.";
}

function renderUndo() {
  savedUi.undo.hidden = undoSteps.length === 0;
  savedUi.undoText.textContent = undoSteps.length === 0 ? "" : undoText(undoSteps.at(-1));
}

/** Cards are the slow part of a long list, so an imported collection is shown in portions. */
const PORTION = 50;
let portion = PORTION;

function renderSaved() {
  // Deleted here or in another tab: no card is left to untick it on.
  for (const key of chosen.keys()) if (!shownResults.includes(key) && !isSaved(key)) chosen.delete(key);
  const query = savedUi.search.value;
  let found = saved.filter((item) => matches(item, query));
  const listed = comparedWith();
  let complete = 0;
  let toCheck = 0;
  if (listed.length > 0) {
    const counted = found.map((item) => ({ item, needs: countFridge(markFridge(item.recipe, listed)) }));
    const nothingMissing = counted.filter(({ needs }) => needs.missing === 0);
    complete = nothingMissing.length;
    toCheck = nothingMissing.filter(({ needs }) => needs.doubtful > 0).length;
    found = counted.sort((a, b) => leastMissingFirst(a.needs, b.needs)).map(({ item }) => item);
  }
  const open = new Set([...savedCards.keys()].filter((key) => savedCards.get(key).card.querySelector("details").open));
  savedCards.clear();
  savedUi.list.replaceChildren(
    ...found.slice(0, portion).map((item) => {
      const key = recipeKey(item.recipe);
      const { card, update } = renderCard(key, item, { heading: "h3", collapsed: true });
      card.querySelector("details").open = open.has(key);
      savedCards.set(key, Object.assign(update, { card }));
      return card;
    }),
  );
  savedUi.more.hidden = found.length <= portion;
  savedUi.more.textContent = `Show more (${found.length - portion} left)`;
  savedUi.link.hidden = saved.length === 0;
  savedUi.link.textContent = `Saved recipes (${saved.length})`;
  savedUi.tools.hidden = saved.length === 0;
  for (const button of savedUi.files.querySelectorAll(".needs-recipes")) button.hidden = saved.length === 0;
  const lines = [];
  if (saved.length === 0) lines.push("Nothing saved yet. Recipes you save stay in this browser, also after you close the page.");
  else if (found.length === 0) lines.push(`No saved recipe matches "${query.trim()}".`);
  else if (listed.length > 0) lines.push(`${complete} of ${count(found.length)} ${complete === 1 ? "has" : "have"} nothing missing${toCheck > 0 ? `, but in ${toCheck} of them there is something to check` : ""}. Only names are compared, not amounts.`);
  else if (savedUi.compare.checked) lines.push("Enter your ingredients at the top of the page to compare them.");
  if (unreadable > 0) lines.push(`Some stored data (${unreadable}) could not be read. It is left as it is.`);
  savedUi.hint.textContent = lines.join(" ");
  renderUndo();
  renderImport();
}

savedUi.search.addEventListener("input", () => {
  portion = PORTION;
  renderSaved();
});

savedUi.more.addEventListener("click", () => {
  const next = savedCards.size;
  portion += PORTION;
  renderSaved();
  savedUi.list.children[next].querySelector("summary").focus(); // go on reading where the list ended
});

const ingredientsField = form.elements.namedItem("ingredients");

/** What saved recipes are compared with, or nothing if they keep the marks they were saved with. */
function comparedWith() {
  if (!savedUi.compare.checked) return [];
  return splitIngredients(ingredientsField.value).map((name) => name.trim()).filter(Boolean);
}

function compareAgain() {
  renderSaved();
  refresh();
}
savedUi.compare.addEventListener("change", compareAgain);
let typing;
ingredientsField.addEventListener("input", () => {
  clearTimeout(typing);
  if (savedUi.compare.checked) typing = setTimeout(compareAgain, 200); // too slow for every key with a long list
});

// ---------- Files ----------

function download(name, type, text) {
  const link = el("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

document.getElementById("export").addEventListener("click", () =>
  download("saved-recipes.txt", "text/plain;charset=utf-8", exportText(saved.map(latest), currentDiet())));

document.getElementById("backup").addEventListener("click", () => {
  const day = new Date().toLocaleDateString("sv-SE"); // 2026-12-30, in local time
  download(`saved-recipes-${day}.json`, "application/json", backupText(saved.map(latest)));
});

const importUi = {
  button: document.getElementById("import-button"),
  file: document.getElementById("import-file"),
  panel: document.getElementById("import"),
  title: document.getElementById("import-title"),
  text: document.getElementById("import-text"),
  add: document.getElementById("import-add"),
  replace: document.getElementById("import-replace"),
};
/** A file that was read and waits for a decision. */
let pending;
let latestFile;

importUi.button.addEventListener("click", () => importUi.file.click());

importUi.file.addEventListener("change", async () => {
  const file = importUi.file.files[0];
  importUi.file.value = ""; // so that choosing the same file again is a change
  if (!file) return;
  latestFile = file;
  closeImport(); // the buttons belong to the file before
  savedUi.error.textContent = "";
  try {
    if (file.size > BACKUP_LIMITS.bytes) throw new BackupError(`This file is too large. A backup can have up to ${BACKUP_LIMITS.bytes / 1e6} MB.`);
    const text = await file.text().catch(() => { throw new BackupError("The browser could not read this file."); });
    if (file !== latestFile) return; // another one was chosen meanwhile
    const backup = readBackup(text);
    if (backup.items.length === 0) {
      throw new BackupError(backup.unreadable > 0 ? "None of the recipes in this backup can be read." : "There are no recipes in this backup.");
    }
    pending = { name: file.name, ...backup };
  } catch (err) {
    if (!(err instanceof BackupError)) throw err;
    savedUi.error.textContent = `${file.name}: ${err.message} Nothing was changed.`;
  }
  renderImport();
  if (pending) importUi.title.focus();
});

/** What the buttons would do now. Another tab may have changed the saved recipes since the file was chosen. */
function renderImport() {
  importUi.panel.hidden = !pending;
  if (!pending) return;
  const { items, repeated, unreadable } = pending;
  const { added, kept, removed } = importInto(saved, items, true);
  const updated = kept.filter(({ before, after }) => after.diets.length > before.diets.length || after.recipe.notes.length > before.recipe.notes.length).length;
  const total = saved.length + added.length;
  const tooMany = added.length > 0 && saved.length > 0 && total > BACKUP_LIMITS.total;
  importUi.title.textContent = `Import ${pending.name}`;
  importUi.text.replaceChildren(...[
    `${count(items.length)} in the file: ${added.length} new, ${kept.length} already saved.`,
    updated > 0 ? `${count(updated)} you already have will also get the diets and warnings from the file.` : "",
    repeated > 0 ? `${count(repeated)} listed more than once will be added once.` : "",
    unreadable > 0 ? `${count(unreadable)} could not be read and will be left out.` : "",
    tooMany ? `They cannot be added: that would make ${total} recipes, more than ${BACKUP_LIMITS.total}.` : "",
    removed.length > 0 ? `Replacing removes ${count(removed.length)} you have saved that ${removed.length === 1 ? "is" : "are"} not in the file.` : "",
  ].filter(Boolean).map((line) => el("li", "", line)));
  importUi.add.hidden = tooMany || (added.length === 0 && updated === 0);
  importUi.add.textContent = added.length > 0 ? `Add ${count(added.length)}` : `Update ${count(updated)}`;
  importUi.replace.hidden = removed.length === 0;
}

function closeImport() {
  pending = undefined;
  renderImport();
}

function runImport(replace) {
  const { items } = pending;
  const before = new Map([...items, ...saved].map((item) => recipeKey(item.recipe)).map((key) => [key, known.get(key)]));
  let result;
  // Worked out from what is stored at this moment, see updateSaved.
  if (!changeSaved((current) => (result = importInto(current, items, replace)).items)) return;
  for (const item of result.added) chosenServings.set(recipeKey(item.recipe), item.servings);
  undoSteps.push({ result, known: before, removed: result.removed.map((item) => ({ item, onList: chosen.has(recipeKey(item.recipe)) })) });
  pending = undefined;
  savedUi.search.value = ""; // or the new recipes could be hidden
  renderSaved();
  refresh();
  savedUi.heading.focus();
}

importUi.add.addEventListener("click", () => runImport(false));
importUi.replace.addEventListener("click", () => runImport(true));
document.getElementById("import-cancel").addEventListener("click", () => {
  closeImport();
  importUi.button.focus();
});

// Another tab saved or deleted something.
window.addEventListener("storage", (e) => {
  if (e.key !== SAVED_KEY && e.key !== null) return;
  loadSaved();
  renderSaved();
  refresh();
});

// ---------- Diet ----------

const DIET_KEY = "recipe-suggester.diet";
/** The diet of the last answer and what the server said about it. */
let answered = { diet: "", notice: "" };

function renderDietNotices() {
  const diet = currentDiet();
  const now = dietNotice(diet) ?? "";
  const changed = shownResults.length > 0 && diet !== answered.diet;
  const lines = [answered.notice];
  if (changed) {
    lines.push(
      diet ? `The recipes below were not made for "${diet}", which you entered later. ${now}`
      : "You have emptied the dietary restriction. Warnings from the search stay.",
    );
  }
  dietNotices.replaceChildren(...lines.filter(Boolean).map((line) => el("p", "notice", line)));
  savedUi.diet.hidden = saved.length === 0;
  savedUi.diet.textContent = diet
    ? `Saved recipes are checked against "${diet}" too. ${now}`
    : "No dietary restriction is entered above, so you only see warnings for the restrictions a recipe was saved with.";
}

const dietMemory = document.getElementById("diet-memory");
/** What this tab last saw in the storage. If it is something else, another tab has written it. */
let storedDiet = "";
let otherTabs = "";

function recallDiet() {
  try {
    storedDiet = localStorage.getItem(DIET_KEY) ?? "";
    dietField.value = joinDiets(storedDiet, dietField.value);
  } catch {
    // Blocked by the browser; typing a restriction says so.
  }
}

function rememberDiet() {
  try {
    const now = localStorage.getItem(DIET_KEY) ?? "";
    if (now !== storedDiet) otherTabs = now;
    const both = joinDiets(otherTabs, dietField.value);
    localStorage.setItem(DIET_KEY, both);
    storedDiet = both;
    dietMemory.textContent = joinDiets(dietField.value, otherTabs) === dietField.value ? ""
      : `Also remembered from another tab: "${otherTabs}". It is not used here until you reload the page.`;
  } catch {
    dietMemory.textContent = "This browser could not remember this restriction. Enter it again after you reload the page.";
  }
}

dietField.addEventListener("input", () => {
  rememberDiet();
  refresh();
});

function setStatus(text, isError = false) {
  statusEl.className = isError ? "error" : "";
  statusEl.textContent = text;
}

async function requestRecipes(fields, signal) {
  let res;
  try {
    res = await fetch("/api/recipes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields),
      signal,
    });
  } catch {
    signal.throwIfAborted();
    throw new Error("The server did not respond. Check that it is still running.");
  }
  const data = await res.json().catch(() => ({}));
  signal.throwIfAborted();
  if (!res.ok) throw new Error(data.error || `The server answered with an error (${res.status}).`);
  return data;
}

let running;
cancelButton.addEventListener("click", () => running?.abort());

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (running) return; // Enter in a field also submits
  running = new AbortController();
  const { signal } = running;
  cancelButton.hidden = false;
  button.disabled = true;
  // Paid-for recipes stay until there are new ones.
  const previous = results.childElementCount > 0 ? " The recipes below are from your previous search." : "";
  setStatus(`Looking for recipes. This can take a minute.${previous}`);
  try {
    const fields = Object.fromEntries(new FormData(form)); // the form can change while we wait
    const diet = fields.dietary.trim();
    const { recipes, demo, dietNotice: notice } = await requestRecipes(fields, signal);
    answered = { diet, notice: notice ?? "" };
    render(recipes, diet);
    const count = `${recipes.length} ${demo ? "sample " : ""}${recipes.length === 1 ? "recipe" : "recipes"}`;
    setStatus(demo ? `${count}. Not made for your diet or allergies.` : `${count}.`);
  } catch (err) {
    if (signal.aborted) setStatus(`Cancelled. No further attempts are made, but one already sent may still be billed.${previous}`);
    else setStatus(err.message + previous, true);
  } finally {
    running = undefined;
    button.disabled = false;
    if (document.activeElement === cancelButton) button.focus(); // it is about to disappear
    cancelButton.hidden = true;
  }
});

recallDiet();
loadSaved();
compareAgain();

window.addEventListener("pageshow", compareAgain); // a browser may put back what was typed

fetch("/api/status")
  .then((res) => res.json())
  .then(({ mode }) => {
    document.getElementById("demo-notice").hidden = mode !== "demo";
    document.getElementById("setup-notice").hidden = mode !== "unconfigured";
  })
  .catch(() => {}); // the form reports its own errors
