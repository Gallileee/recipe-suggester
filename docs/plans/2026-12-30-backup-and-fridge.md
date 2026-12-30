# Backup files for saved recipes, and what they need from today's fridge

Goal: saved recipes survive a new computer or a cleared browser, and are useful before paying for another answer.

## Acceptance criteria

**1. Backup and import**
1. "Download backup" saves every readable saved recipe as JSON, with its diets, warnings, servings and date.
   Importing that file into an empty browser gives the same recipes.
2. Choosing a file changes nothing yet. The page says how many recipes are new, already saved, repeated or unreadable,
   and offers to add them or to replace the saved ones.
3. A recipe that is already saved is never doubled. It keeps its servings and date and gains the diets and warnings of
   the file, so an import cannot weaken an allergy warning.
4. A damaged, foreign, newer or huge file gives a clear message and changes nothing. One bad entry does not block the rest.
5. Undo restores what was there before, also after a replace. If a recipe has changed since the import, Undo keeps the
   diets it has instead of guessing.
6. Another tab's changes survive, and a full storage changes nothing.

**2. Saved recipes against the ingredients in the form**
1. A checkbox compares saved recipes with the ingredients field and sorts them by how little is missing. No request is sent.
2. Only the same name counts as "have it". A similar one ("rice" for "cooked rice") is marked to check.
3. The shopping list uses the same marks. What is stored does not change, and warnings stay.

Not included: sync, other apps' recipe formats, comparing amounts, a backup of the dietary restriction (a file from
somebody else must not change yours).
