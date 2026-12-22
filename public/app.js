const form = document.getElementById("form");
const statusEl = document.getElementById("status");
const results = document.getElementById("results");
const dietNotice = document.getElementById("diet-notice");
const button = document.getElementById("submit");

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

function render(recipes) {
  results.replaceChildren();
  for (const r of recipes) {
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
    );
    results.append(card);
  }
}

function setStatus(text, isError = false) {
  statusEl.className = isError ? "error" : "";
  statusEl.textContent = text;
}

async function requestRecipes() {
  let res;
  try {
    res = await fetch("/api/recipes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
  } catch {
    throw new Error("The server did not respond. Check that it is still running.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `The server answered with an error (${res.status}).`);
  return data;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  button.disabled = true;
  results.replaceChildren();
  dietNotice.hidden = true;
  setStatus("Looking for recipes. This can take a minute.");
  try {
    const { recipes, demo, dietNotice: notice } = await requestRecipes();
    render(recipes);
    dietNotice.textContent = notice ?? "";
    dietNotice.hidden = !notice;
    const count = `${recipes.length} ${demo ? "sample " : ""}${recipes.length === 1 ? "recipe" : "recipes"}`;
    setStatus(demo ? `${count}. Not made for your diet or allergies.` : `${count}.`);
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    button.disabled = false;
  }
});

fetch("/api/status")
  .then((res) => res.json())
  .then(({ mode }) => {
    document.getElementById("demo-notice").hidden = mode !== "demo";
    document.getElementById("setup-notice").hidden = mode !== "unconfigured";
  })
  .catch(() => {}); // the form reports its own errors
