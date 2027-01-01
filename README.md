# Recipe Suggester

Give it the ingredients you have in the fridge plus optional constraints (dietary restriction, cuisine,
max cook time, servings) and it returns **three recipe suggestions**. Each recipe has a title, the full
ingredient list with the items you are **missing** clearly marked, step-by-step instructions and an
estimated cook time.

It works with three AI providers: **Anthropic Claude**, **OpenAI** and **Google Gemini**. The app uses
whichever API key you put in `.env`. Every provider is asked for JSON that follows the same schema, and
the response is validated and compared with your request before it is shown. There is a CLI and a minimal web UI.

## Try it without an API key

```bash
git clone https://github.com/Gallileee/recipe-suggester.git
cd recipe-suggester
npm install
npm run demo                                # web UI at http://localhost:3000
npm start -- --demo "eggs, rice, garlic"    # or the CLI
```

![Web UI in demo mode, with sample recipes](docs/screenshots/demo-1440.png)

Demo mode returns three built-in sample recipes through the same validation as real answers. They are not
AI answers: your ingredients only decide what is marked as missing, and diet, cuisine, time and servings are
ignored. The page, the CLI and every recipe title say so. Demo mode only runs when you ask for it (`--demo` or
`PROVIDER=demo`); a missing or rejected key is always an error.

## Features

- **Input:** ingredient list + any subset of `--diet`, `--cuisine`, `--max-time`, `--servings`.
- **Output per recipe:** title, ingredients (`[x]` have it / `[ ]` missing), numbered steps, estimated cook time.
- **Checked answers:** cook time, servings, diet and the "in your fridge" marks are compared with your request. See
  [How answers are checked](#how-answers-are-checked).
- **Shopping list:** the missing ingredients of the recipes you choose, merged into one list to copy or print. See
  [Shopping list](#shopping-list).
- **Other servings:** the page scales the amounts of a recipe, and says what it could not scale. See
  [Other servings](#other-servings).
- **Saved recipes:** keep recipes in your browser, search them, delete with undo, export as text. Allergy warnings
  stay, and new ones are added when you change the diet. See [Saved recipes](#saved-recipes).
- **Backup and import:** move saved recipes to another browser as a file, with a preview before anything changes and
  undo after. See [Backup and import](#backup-and-import).
- **What can I cook now:** compare saved recipes with today's ingredients, without asking the AI again. See
  [Saved recipes and today's fridge](#saved-recipes-and-todays-fridge).
- **Error handling:** input validation, friendly messages for a missing/invalid API key, refusals and cut-off responses.
- **Multiple providers:** Claude, OpenAI or Gemini, picked automatically from the key you set. See [Choosing the AI provider](#choosing-the-ai-provider).
- **Retries:** transient API failures (429 rate limit, 5xx / 529 overloaded, timeouts, network errors and
  responses that don't match the schema) are retried up to 3 times with exponential backoff + jitter, and never
  earlier than the provider asks (`Retry-After`, or the waiting time in Gemini's error body). If that is over 60 s, the app stops and tells you how long to wait.
  Everything together takes at most 180 s (see [src/retry.ts](src/retry.ts)). Non-transient errors (e.g. 400, 401)
  fail immediately.
- **Cancel:** the button in the page, or closing it, aborts the running provider call and prevents any further one.
- **Secrets:** API keys are read from environment variables (or a git-ignored `.env` file) and are never committed.
- **Web UI (bonus):** `npm run web` → http://localhost:3000, on your computer only. See [Web server security](#web-server-security).
- **Demo mode:** sample recipes without a key, for trying the app.

## Setup

Requirements: Node.js 18.12+ (22 LTS recommended) and an API key from **one** of:

| Provider  | Where to get a key                                    | Note                       |
| --------- | ----------------------------------------------------- | -------------------------- |
| Anthropic | https://console.anthropic.com → API Keys              | paid                       |
| OpenAI    | https://platform.openai.com/api-keys                  | paid                       |
| Gemini    | https://aistudio.google.com/apikey                    | has a free tier            |

```bash
git clone https://github.com/Gallileee/recipe-suggester.git
cd recipe-suggester
npm install
cp .env.example .env      # Windows PowerShell: copy .env.example .env
# open .env and paste your key after ANTHROPIC_API_KEY=, OPENAI_API_KEY= or GEMINI_API_KEY=
npm run build
```

## Environment variables

| Variable            | Required        | Default            | Description                                              |
| ------------------- | --------------- | ------------------ | -------------------------------------------------------- |
| `ANTHROPIC_API_KEY` | one of the keys | –                  | Anthropic (Claude) API key.                              |
| `OPENAI_API_KEY`    | one of the keys | –                  | OpenAI API key.                                          |
| `GEMINI_API_KEY`    | one of the keys | –                  | Google Gemini API key.                                   |
| `PROVIDER`          | no              | auto               | Force a provider: `anthropic`, `openai`, `gemini` or `demo`. |
| `ANTHROPIC_MODEL`   | no              | `claude-opus-5-5`  | Claude model.                                            |
| `OPENAI_MODEL`      | no              | `gpt-6-luna`       | OpenAI model.                                            |
| `GEMINI_MODEL`      | no              | `gemini-3.6-flash` | Gemini model (newer `gemini-3.8-flash` also works, but was often overloaded). |
| `PORT`              | no              | `3000`             | Port for the web UI (`npm run web`).                     |
| `HOST`              | no              | `127.0.0.1`        | Address the web server listens on. Anything but loopback lets others spend your quota. |
| `MAX_REQUESTS_PER_MINUTE` | no        | `10`               | Recipe requests the web server accepts per minute, all visitors together. |

Variables can be set in the shell or in a `.env` file in the project root (loaded with `dotenv`).
`.env` is listed in `.gitignore`.

## Choosing the AI provider

1. If `PROVIDER` is set, that provider is used. Its key must also be set, otherwise the app stops with a clear error.
2. Otherwise the app uses the first key it finds, in this order: `ANTHROPIC_API_KEY` → `OPENAI_API_KEY` → `GEMINI_API_KEY`.
3. If no key is set, the app tells you to create `.env`.

The CLI prints which provider and model it is using, e.g. `Asking gemini (gemini-3.6-flash) for recipe ideas...`.

| Provider  | How it is called                                                                   |
| --------- | ---------------------------------------------------------------------------------- |
| Anthropic | official `@anthropic-ai/sdk`, structured outputs (`messages.parse` + zod schema)   |
| OpenAI    | Responses API over HTTP, `text.format` = strict JSON Schema                        |
| Gemini    | `generateContent` over HTTP, `responseMimeType: application/json` + JSON Schema    |

OpenAI and Gemini are called with Node's built-in `fetch`, because their current SDKs need Node 20/22+.
On Node 18 this prints a one-time `ExperimentalWarning: The Fetch API is an experimental feature`, which is harmless.

## Usage

### CLI

```bash
npm start -- [options] <ingredients...>
```

| Option                 | Description                                         |
| ---------------------- | --------------------------------------------------- |
| `-d, --diet <text>`    | Dietary restriction, e.g. `vegetarian`, `gluten-free` |
| `-c, --cuisine <text>` | Preferred cuisine, e.g. `italian`                   |
| `-t, --max-time <min>` | Maximum total cook time in minutes                  |
| `-s, --servings <n>`   | Number of servings (default 2)                      |
| `-l, --shopping-list`  | Add one shopping list; in a terminal you choose for which recipes, otherwise for all |
| `--demo`               | Show sample recipes, no AI and no key               |
| `--json`               | Print raw JSON instead of formatted text            |
| `-h, --help`           | Show help                                           |

Ingredients can be separate arguments or one comma-separated string.
Limits: 50 ingredients, 80 characters per text value, 50 servings, 1440 minutes.

### Web UI

```bash
npm run web
```

Open http://localhost:3000, type your ingredients, optionally fill in constraints and click **Suggest recipes**.
The page calls `POST /api/recipes` with JSON like
`{"ingredients": "eggs, rice", "dietary": "vegetarian", "maxCookTimeMinutes": 30, "servings": 2}`.

### Tests

```bash
npm test
npm run test:e2e      # the page in a real browser; needs Node 20+
```

The tests cover input validation, prompt building, retries, waiting and cancelling, schema validation of answers, provider
selection, scaling, saved recipes, backup files, how each provider's errors are mapped, the web server's endpoints (including the attacks below) and the
CLI. Providers are fakes, so no API key or network is needed, and the browser tests fail if the page contacts any
other address. They use Microsoft Edge on your computer and Chromium in CI. CI runs the typecheck, build and tests on
Node 18, 22 and 24, and the browser tests on Node 22.

## How answers are checked

A model can claim to follow the rules and still not do it, so [src/check.ts](src/check.ts) compares every recipe with
the request.

| Check | What happens |
| --- | --- |
| Cook time over your limit, or below 1 minute | ask again, then a note |
| Other number of servings than asked (2 if you did not say) | ask again, then a note |
| Obvious diet conflict, e.g. butter in a vegan recipe | ask again, then a note |
| Possible diet conflict, e.g. pesto with a nut allergy | a note |
| Marked as in your fridge, but not on your list, or the reverse | a note, and the ingredient is marked "check" |

"Ask again" means one more call with the reasons, never a loop. The best recipes of both answers are shown, and **the
diet decides first**: a recipe without a conflict is never replaced by one that has one, however well that fits the time
limit. What is still wrong carries a note. If the second call fails, you get the first answer with its notes. Doubts
do not trigger a second call: a product that only often contains something, or a fridge mark. Names are compared word by
word, which cannot see synonyms ("scallions" and "spring onions") or other languages, so that is not worth paying for.

**Diets and allergies: the check is not a guarantee and does not replace reading labels.** It compares English
ingredient names with a list ([src/diet.ts](src/diet.ts)) built around the 14 allergens of EU food law, plus vegan,
vegetarian, pescatarian, lactose, meat, pork, honey, alcohol, halal and kosher.

- The answer says which parts of your diet were checked and which were not, e.g. `nut-free, garlic allergy`:
  nut-free was checked, "garlic" was not.
- In doubt it warns, so expect some false alarms. Only exact names like "beef tomato" or "almond milk" are exceptions.
- Only a part that plainly ends in "ok", "fine" or "allowed" is not treated as a restriction: `vegetarian (eggs ok)`.
- The title and the steps are read too, because a model can forget to list an ingredient. A food found only there is a doubt.
- A restriction it has no list for, such as another language, is named on the recipe as not checked.
- It does not know about traces or what a product is made of.

The cook time is the model's own estimate; only the number is compared with your limit.

## Shopping list

In the page, tick recipes and the list below them updates; **Copy** and **Print** take only the list. Ticked recipes
stay when you search again. In the CLI, add
`--shopping-list` (with `--json` the output becomes `{ "recipes": [...], "shoppingList": { "buy": [...], "check": [...] } }`).

- Names are merged when they are the same apart from plurals ("cookies", "loaves"), case and words like "large" or "grated". "Rice" and
  "brown rice" stay two lines.
- Amounts are added only within one kind of unit: g and kg, oz and lb, ml and l, tsp and tbsp, or the same countable
  thing (pieces, cloves, cans, cups). An amount that is not fully understood is never added: `500 ml + 1 cup`,
  `1 can (400 g) + 1 can (400 g)`, ranges, "a can", "2 large".
- Ingredients with a doubtful fridge mark are listed under **Check at home**.

The page and the CLI run the same code, [src/shopping.ts](src/shopping.ts).

## Other servings

**−** and **+** on a recipe in the page change its amounts, and the shopping list follows.

- Amounts are always worked out from the original, so going up and down again ends where it started.
- An amount that is not fully understood is not guessed: `2-3 cloves`, `1 can (400 g)`, `1.500 g` or "a handful" stay as they are
  and say "for 2 servings", also in the shopping list.
- The steps and the cook time are **not** scaled, and the page says so.

The code is in [src/scale.ts](src/scale.ts).

## Saved recipes

**Save recipe** keeps a recipe in this browser (`localStorage`), with the servings you chose. Nothing is sent to the
server, and there is no sync between browsers. You can search by title and ingredient, and download all of them as one
text file for reading and printing. To move them to another browser, use a [backup](#backup-and-import).

Saving must not make an allergy warning disappear, so:

- a recipe keeps the warnings it had, also through delete, undo and saving it again, and the diets it was asked for or saved with are checked again each time it is shown;
- every recipe on the page, saved or not, is also checked against the dietary restriction in the form while you type.
  That can only add warnings;
- the restriction is remembered in this browser and is still there after a reload. Restrictions from two tabs are joined,
  and if the browser cannot store it, the page says so;
- warnings are visible before you open a saved recipe, and they are in the exported file.

This is the same check as for new answers, with the same limits: see [How answers are checked](#how-answers-are-checked).
Saved data that cannot be read is reported and left alone. The code is in [src/saved.ts](src/saved.ts).

### Backup and import

**Download backup** saves your recipes as a JSON file with their diets, warnings and servings. **Import backup** reads
it in this or another browser. The file never leaves your computer.

- Choosing a file changes nothing yet. The page first says how many recipes are new, already saved, repeated or
  unreadable, then you add them or replace the ones you have.
- A recipe you already have is not doubled. It keeps its servings and gets the diets and warnings of both copies, also
  when you replace, so an import cannot remove an allergy warning from it.
- **Undo** puts everything back. An imported recipe that was changed or saved again by hand since then stays. If you
  have searched since the import, recipes you already had keep the diets they have now, because the search may have
  asked for one of them.
- A damaged file, another app's file, one from a newer version or one over 20 MB is refused with
  the reason. Single entries that cannot be read are left out and counted.
- Adding stops at 1000 recipes in total. Restoring into an empty browser and replacing have no such limit.
- The dietary restriction in the form is not part of a backup, so somebody else's file cannot change yours. In a new
  browser, enter it again.
- A backup is not encrypted or signed. Whoever edits the file can remove warnings from it; the diets that are still in
  it are checked again.

The code is in [src/backup.ts](src/backup.ts).

### Saved recipes and today's fridge

A saved recipe remembers what you were missing when you saved it. Tick **Compare with the ingredients above** to mark it
against the ingredients in the form instead and put the recipes that need the least first. The shopping list follows.
Nothing is sent, and what is stored does not change.

![Saved recipes compared with the ingredients in the form](docs/screenshots/saved-compare-1440.png)

Only the same name counts as having it. A similar one, like "rice" for "cooked rice", is marked to check. Synonyms are
not recognised, amounts are not compared, and salt or oil count as missing unless you list them. The code is in
[src/fridge.ts](src/fridge.ts).

## Web server security

The web server takes input from anyone who can reach it and spends the owner's API money, so it:

- listens on this computer only, unless `HOST` says otherwise, and on loopback also checks the `Host` header (DNS rebinding);
- accepts only `application/json`, so other websites cannot post to it from your browser;
- allows 10 recipe requests per minute in total. One request makes at most 5 provider calls (3 retries and
  asking again once), and they stop when the visitor cancels or leaves;
- refuses bodies over 10 kB and input over the limits above, and caps the length of every answer;
- shows recipes as text under a Content-Security-Policy that blocks inline script;
- keeps keys and provider error details in the server process and its log.

Limits you should know about:

- **Prompt injection is contained, not prevented.** An ingredient can still carry instructions to the model. Input
  is short and kept on its own lines, and an answer that is not a list of recipes is rejected, but the text inside
  a recipe can be influenced.
- There is no login, and the request limit is kept in memory and shared by everyone. Before opening the server to
  a network, put authentication in front of it and set a spending limit at the provider.
- Cancelling closes the connection to the provider, but a call that was already sent may still be billed.
- Saved recipes and the dietary restriction are stored unencrypted in the browser. On a shared computer, others who use
  the same browser profile can read them.
- Diets are only checked for obvious conflicts, see [How answers are checked](#how-answers-are-checked).

## Example run

Real run with a Gemini key in `.env` (default model `gemini-3.6-flash`), made before answers were checked: today the
parmesan would get a note. The first two attempts hit a
503 "high demand" error, so you can see the
retry logic at work:

```bash
npm start -- "eggs, rice, spinach, garlic, parmesan" --diet vegetarian --max-time 30 --servings 2
```

```text
Asking gemini (gemini-3.6-flash) for recipe ideas...
Transient error (gemini API error 503: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.); retry 1 in 1.1 s...
Transient error (gemini API error 503: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.); retry 2 in 2.2 s...

1. Garlic Spinach Fried Rice with Fried Eggs
   Cook time: ~20 min | Servings: 2

   Ingredients:
     [x] cooked rice (3 cups)
     [x] spinach (150 g)
     [x] garlic (3 cloves)
     [x] eggs (2 pcs)
     [x] grated parmesan (30 g)
     [ ] vegetable oil (1 tbsp)   <- MISSING
     [ ] salt (1/2 tsp)   <- MISSING
     [ ] black pepper (1/4 tsp)   <- MISSING

   Steps:
     1) Finely mince the garlic cloves and roughly chop the spinach.
     2) Heat vegetable oil in a large skillet over medium heat.
     3) Add minced garlic and saute for 1 minute until fragrant.
     4) Toss in chopped spinach and stir-fry until wilted, about 2 minutes.
     5) Add cooked rice to the skillet, breaking up any clumps, and stir-fry for 3 to 4 minutes until heated through.
     6) Season with salt, black pepper, and fold in grated parmesan cheese.
     7) In a separate small non-stick pan, fry the eggs to your desired doneness.
     8) Divide the spinach fried rice between two plates and top each with a fried egg.

------------------------------------------------------------

2. Cheesy Spinach Garlic Omelet with Rice
   Cook time: ~15 min | Servings: 2

   Ingredients:
     [x] eggs (4 pcs)
     [x] spinach (100 g)
     [x] garlic (2 cloves)
     [x] parmesan (40 g)
     [x] cooked rice (2 cups)
     [ ] butter (1 tbsp)   <- MISSING
     [ ] salt (1/2 tsp)   <- MISSING

   Steps:
     1) Warm cooked rice and divide onto two serving plates.
     2) Whisk eggs with a pinch of salt in a medium bowl until smooth.
     3) Melt half the butter in a pan over medium heat, add minced garlic and spinach, sautéing until wilted, then set aside.
     4) Melt remaining butter in the skillet over medium-low heat and pour in whisked eggs.
     5) Gently lift edges to let raw egg flow underneath until mostly set.
     6) Sprinkle sautéed garlic spinach and grated parmesan over half of the omelet.
     7) Fold omelet over, slice in half, and serve each portion alongside warm rice.

------------------------------------------------------------

3. Spinach Parmesan Egg Drop Rice Soup
   Cook time: ~25 min | Servings: 2

   Ingredients:
     [x] cooked rice (2 cups)
     [x] eggs (2 pcs)
     [x] spinach (100 g)
     [x] garlic (2 cloves)
     [x] parmesan (30 g)
     [ ] vegetable broth (4 cups)   <- MISSING
     [ ] olive oil (1 tbsp)   <- MISSING
     [ ] salt and pepper (to taste)   <- MISSING

   Steps:
     1) Heat olive oil in a soup pot over medium heat, add minced garlic, and sauté for 1 minute.
     2) Pour in vegetable broth and bring to a gentle simmer.
     3) Whisk eggs and grated parmesan together in a small bowl until combined.
     4) Stir cooked rice and spinach into the simmering broth until spinach wilts.
     5) Slowly drizzle egg and parmesan mixture into the simmering soup while stirring gently to form egg ribbons.
     6) Season with salt and pepper to taste, then ladle into two bowls and serve hot.

[x] = you have it   [ ] = missing, need to buy
```

## Project structure

```
src/recipes.ts           core logic: validation, prompt, schema
src/check.ts             compares each recipe with the request
src/shopping.ts          shopping list, shared by the CLI and the page
src/scale.ts             amounts for another number of servings
src/saved.ts             saved recipes: storage, search, checking again, export
src/backup.ts            backup file: reading, importing, undo
src/fridge.ts            saved recipes against today's ingredients
src/format.ts            a recipe as text
src/diet.ts              list of obvious diet conflicts
src/ingredients.ts       comparing ingredient names
src/retry.ts             retries, Retry-After, time limit and cancelling
src/providers/index.ts   provider selection from env (PROVIDER / which key is set)
src/providers/anthropic.ts  Claude via the Anthropic SDK
src/providers/openai.ts  OpenAI Responses API
src/providers/gemini.ts  Google Gemini API
src/providers/http.ts    shared fetch helper with error mapping
src/providers/demo.ts    sample recipes for demo mode
src/cli.ts       command-line interface
src/app.ts       HTTP endpoints, request checks and rate limit
src/server.ts    starts the web server from the environment
public/          web UI (HTML, CSS and JavaScript, no build step)
src/test/        unit tests (node:test)
src/test/e2e/    browser tests (Playwright)
```
