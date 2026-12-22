import { formatItem, formatShoppingList, shoppingList } from "/shopping.js";

const form = document.getElementById("form");
const statusEl = document.getElementById("status");
const results = document.getElementById("results");
const dietNotice = document.getElementById("diet-notice");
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
  list.setAttribute("aria-label", "Does not match your request");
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

function renderChoice(recipe, recipes) {
  const label = el("label", "choice");
  const box = el("input");
  box.type = "checkbox";
  box.checked = chosen.has(recipe);
  box.setAttribute("aria-label", `Add to the shopping list: ${recipe.title}`);
  box.addEventListener("change", () => {
    if (box.checked) chosen.add(recipe);
    else chosen.delete(recipe);
    renderShopping(recipes.filter((r) => chosen.has(r)));
  });
  label.append(box, "Add to the shopping list");
  return label;
}

/** Recipes on the shopping list. They stay on the page when a new search replaces the others. */
const chosen = new Set();

const sameRecipe = (a, b) =>
  a.title === b.title && JSON.stringify([a.ingredients, a.steps]) === JSON.stringify([b.ingredients, b.steps]);

function render(recipes) {
  // The same recipe again replaces the old copy: its notes are about this request.
  for (const old of [...chosen]) {
    const again = recipes.find((r) => sameRecipe(r, old));
    if (!again) continue;
    chosen.delete(old);
    chosen.add(again);
  }
  const kept = [...chosen].filter((r) => !recipes.includes(r));
  const shown = [...recipes, ...kept];
  renderShopping(shown.filter((r) => chosen.has(r)));
  results.replaceChildren();
  for (const r of shown) {
    if (r === kept[0]) {
      results.append(el("h2", "", "Still on your shopping list"), el("p", "hint", "From an earlier search, so checked against that request, not this one."));
    }
    const card = el("article");
    const missing = r.ingredients.filter((i) => !i.inFridge).length;
    const ingredients = el("ul", "ing");
    for (const i of r.ingredients) {
      ingredients.append(el("li", i.inFridge ? "" : "missing", `${i.name} (${i.quantity})${mark(i)}`));
    }
    const steps = el("ol");
    for (const s of r.steps) steps.append(el("li", "", s));
    card.append(
      el("h2", "", r.title),
      el("p", "meta", `About ${r.estimatedCookTimeMinutes} min, serves ${r.servings}, ${missing || "no"} missing ${missing === 1 ? "ingredient" : "ingredients"}`),
      ...(r.notes.length > 0 ? [renderNotes(r.notes)] : []),
      el("h3", "", "Ingredients"),
      ingredients,
      el("h3", "", "Steps"),
      steps,
      renderChoice(r, shown),
    );
    results.append(card);
  }
}

function setStatus(text, isError = false) {
  statusEl.className = isError ? "error" : "";
  statusEl.textContent = text;
}

async function requestRecipes(signal) {
  let res;
  try {
    res = await fetch("/api/recipes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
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
    const { recipes, demo, dietNotice: notice } = await requestRecipes(signal);
    render(recipes);
    dietNotice.textContent = notice ?? "";
    dietNotice.hidden = !notice;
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

fetch("/api/status")
  .then((res) => res.json())
  .then(({ mode }) => {
    document.getElementById("demo-notice").hidden = mode !== "demo";
    document.getElementById("setup-notice").hidden = mode !== "unconfigured";
  })
  .catch(() => {}); // the form reports its own errors
