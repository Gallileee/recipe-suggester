# Saved recipes, other servings and Gemini's waiting time

Goal: a recipe worth cooking again survives a new search and a reload, can be cooked for another number of people, and
never loses a warning on the way.

## Acceptance criteria

**1. Saved recipes**
1. A recipe can be saved from its card. It is stored in this browser only (`localStorage`), nothing goes to the server.
2. Saved recipes can be searched by title and ingredient, deleted with undo, and exported as a text file.
3. Two tabs do not overwrite each other. Entries the app cannot read are kept, not deleted. A full or blocked storage
   gives an error, and the page still works.

**2. Allergy warnings never get weaker**
1. A saved recipe keeps the warnings it had, and stores the diets it was checked for.
2. Every recipe on the page is checked again when the diet field changes. New warnings are added to the old ones.
   Emptying the field removes only what it added.
3. The diet field is remembered, so a reload cannot silently drop an allergy.
4. Warnings are visible without opening a saved recipe, and are part of the exported text.

**3. Servings**
1. Amounts are scaled from the original every time, so going up and down ends at the original.
2. An amount that is not fully understood is not guessed. It stays and says how many servings it is for, also in the
   shopping list and the export.
3. The page says that the steps and the cook time are not scaled.

**4. Gemini's waiting time**
1. `RetryInfo.retryDelay` in the error body is treated like `Retry-After`. With both, the longer one counts.

Not included: import, sync between browsers, scaling amounts inside the steps.
