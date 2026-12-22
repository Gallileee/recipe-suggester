# Checked answers, a shopping list and polite retries

Goal: the model's answer is checked before anyone cooks from it, the missing items become one list, and no
provider call is paid for that nobody waits for or that the provider asked us not to make yet.

## Acceptance criteria

**1. Checked answers**
1. Code compares every recipe with the request: cook time, servings, and the "in the fridge" marks both ways.
2. A wrong time, wrong servings or an obvious diet conflict is a reason to ask again, once, with the reasons. What is
   still wrong after that is shown with a note. If the second call fails, the first answer is shown with its notes.
3. A doubtful fridge mark is only a note. Names are compared word by word, which cannot see synonyms ("scallions" and
   "spring onions") or other languages, so a mismatch is not certain enough to pay for another answer.
4. Diets: a short list of obvious conflicts gives a warning. The page and the CLI say what was looked for, that no
   warning is not a guarantee, and that it does not replace reading labels.

**2. Shopping list**
1. Missing ingredients of the chosen recipes, one line per ingredient. Amounts are added only within one kind of unit
   (g and kg, ml and l, tsp and tbsp, pieces); everything else stays side by side ("200 g + 1 cup").
2. Doubtful fridge marks go to "Check at home" instead of being bought or dropped.
3. The same code runs in the page (choose recipes, copy, print) and in the CLI (`--shopping-list`).

**3. Retries**
1. `Retry-After` in seconds or as a date is respected. A wait over 60 s ends the request with a clear message: coming
   back earlier than the provider asked would only be refused again.
2. One request takes at most 180 s in total, waiting and asking again included.
3. Cancel in the page, or leaving it, aborts the running provider call and prevents any further one.

Tests use fake providers. Browser tests (Playwright) block every request that is not for the test server.
