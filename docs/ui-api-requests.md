# What the player client needs from the API

**Owner of this file:** whoever owns `public/index.html`.
**Audience:** whoever owns `src/adapter/server.ts`, `src/world/perception.ts`, `src/i18n/index.ts`.

Every item below was hit while building the new player interface against a running
world (`--db data/ui-test.sqlite --port 8791 --pace brisk --dev`, 2026-08-28). The client
already works without any of them — each one has a fallback, named here — so nothing
on this page is blocking. They are listed worst-first by how much the fallback lies.

---

## 1. Bugs the client is currently papering over

These are wrong in the world, not in the interface. The client hides them; it should
not have to.

### 1.1 Five verbs have no name in either language

`actName.hire`, `actName.dismiss`, `actName.quit`, `actName.pay_wages` and
`actName.respond` do not exist in `src/i18n/index.ts`. `t()` returns the key, so
`available[].label` comes back as the literal string `actName.hire`, and until today
a player saw a button that said `actName.hire`.

```
GET /api/observe  ->  availableText[] = { type: 'respond', label: 'actName.respond', ... }
```

*Client fallback:* `verbLabel()` in `index.html` rejects any label matching `/^actName\./`
and falls back to `window.WORLD_VERBS` in `public/ui-strings.js`, which carries all 42
verb names in EN and CS. **Fix:** add the five keys to both dictionaries; the fallback
then becomes dead weight, which is the intended end state.

### 1.2 `ev.wagesMissed` is emitted without its `days` parameter

```
GET /api/world -> "Orin Vask cannot pay Mara Teln. That is {days} day(s) owed."
```

Three of them in a fresh 40-tick world. The placeholder reaches the player verbatim.
*No client fallback is possible* — the client cannot invent the number. Whoever emits
`WagesMissed` (`src/world/wages.ts`) needs to pass `days`.

### 1.3 Arrival lands one tick **after** `busyUntilTick`, and acting in the gap silently cancels the journey

Measured, twice, on a 3-phase trip from Central Square to Meridan Market:

```
move at tick 4  ->  busyUntilTick 7
tick 5  busy 7  at Central Square
tick 6  busy 7  at Central Square
tick 7  busy 7  at Central Square   <-- the world says you are FREE this tick
tick 8  busy 7  at Meridan Market   <-- arrival
```

And on the other character, who used that free tick:

```
move at tick 0  ->  busyUntilTick 3
tick 3: submitted `wait`  ->  ok, busyUntilTick 4
tick 13: still at Central Square. The journey was dropped. Nothing was said.
```

This is the reviewer's *"one phase where I am neither travelling nor arrived"*
(`docs/review-play.md`, Confusing §4) plus a consequence they did not reach: the trip is
lost, permanently and silently.

*Client fallback:* the client keeps its own note of where you set out for, keeps the
travel banner up until you are actually **standing** at the destination, and in the gap
shows *"between places — Meridan Market is a step away · Do anything here and you stay
here"* with an explicit **Give up the journey** button. That is the best a client can do
and it is a patch over an engine behaviour. **Fix:** either resolve arrival on the tick
`busyUntilTick` expires, or hold `busyUntilTick` until arrival — and refuse (or
explicitly abandon, with an event) a competing act while a journey is outstanding.

---

## 2. Fields that would remove a guess

### 2.1 `available[].duration` — what an act costs in time

The single most useful missing field. Games price an action before it is chosen, not
after; `teach` costs two phases and `found` costs four, and a player currently discovers
that by losing an afternoon.

```jsonc
availableText: [{ type: 'teach', duration: 2, ... }]   // phases, from ACTIONS[].duration
```

`actionCatalogue()` already exposes `group` and `params` from the same table — `duration`
is one more property off the same object, in both `/api/grammar` and `availableText`.

*Client fallback:* `DUR` in `index.html`, a hand-copied mirror of the durations in
`src/world/grammar.ts`. It will drift. The client already prefers `a.duration` when present.

### 2.2 `available[].blocked` + `blockedReason` — offered but closed, with the reason

`availableActions()` decides in one place why a verb is unavailable and then throws that
reason away by omitting the verb. The review's §1 (*"the affordance list lies"*) and §2
(*"I could not tell why I was refused work"*) are both this.

```jsonc
{ type: 'work', blocked: true, blockedReasonKey: 'gate.notHired',
  blockedReason: 'Nobody has taken you on at The Bakery.' }
```

*Client fallback:* `closedActions()` in `index.html` re-derives the gates it can verify
**honestly** from data it already holds — nobody is present, the larder is empty, coin
below a threshold, no counter here, no exits. Everything else (hired here? does this
place have a recipe? familiarity? work slots?) is invisible to the client, so those verbs
are simply not shown rather than shown with a guessed reason. Roughly half the repertoire
is therefore still silent about why it is missing.

### 2.3 `self.busy` — what you are occupied *with*

`observe.self.busyUntilTick` says **that** you are busy and never **what** you are doing
or where you are headed.

```jsonc
self: { busy: { untilTick: 7, sinceTick: 4, type: 'move', destinationId: 'pl_town',
                destinationName: 'Meridan Market' } }
```

*Client fallback:* `localStorage['world.travel']`, written when the player commits to a
journey. It is per-browser, so the same character opened in a second tab or on a phone is
told only *"occupied until dusk, day 12"*. `sinceTick` is what the progress bar needs;
without it a non-travel occupation gets no bar at all.

### 2.4 `self.condition`, `self.age`, `self.office`, `self.employment` in `/api/observe`

The character frame is on screen at all times and needs all of these. Today it must
call `/api/profile` alongside every `/api/observe` to get `condition` and `age`, and
**employment is not exposed anywhere at all** — "where do I work" is not answerable by
the API, so the frame shows the office or "no post".

```jsonc
self: { ..., condition: 0.46, age: 30, office: 'none',
        employment: { placeId: 'pl_bakery', placeName: 'The Bakery', wage: 3 } }
```

*Client fallback:* two requests per tick instead of one; the job line reads "no post".

### 2.5 `respond` in `availableActions()`

`respond` is a real verb with a handler in `engine.ts` and it is **never** in
`available`. Since `available` is "a convenience and a UI affordance", the verb that is
the entire point of the `doneToYou` stream should be in it — with the same
co-presence gating everything else gets.

*Client fallback:* the client offers `respond` unconditionally on every `doneToYou` item
that has a `byId`, and disables the buttons with *"{name} is not here"* when the person
is elsewhere. This works, but it means the client is asserting a precondition it inferred
from `grammar.ts` rather than reading it.

### 2.6 `uiStrings()` key list

Seven keys already exist in `src/i18n/index.ts` in **both** locales and are simply
missing from the `keys` array in `uiStrings()`, so they never reach the client:

```
accept  make_light  refuse  ignore  answer  doneToYou  aroundYou
```

The stance labels for the `respond` verb are four of those seven.

Beyond them, the new interface needs about a hundred more. They are written, in EN and CS,
in **`src/i18n/ui-strings.ts`** — a plain data module with no imports, added by the client
owner precisely so that adopting them does not mean editing `src/i18n/index.ts` from two
places at once. Two lines to adopt:

```ts
// src/i18n/index.ts
import { UI_EXTRA } from './ui-strings.ts';
const en: Dict = { ...UI_EXTRA.en, /* existing */ };
const cs: Dict = { ...UI_EXTRA.cs, /* existing */ };

// src/adapter/server.ts, uiStrings()
const keys = [...UI_EXTRA_KEYS, /* existing */];
```

*Client fallback:* `public/ui-strings.js`, the same keys and the same values, loaded in
the browser and consulted only when the server's `ui` object has nothing. The two files
are kept identical by hand. Adopting the module retires the browser copy.

### 2.7 `/api/profile` does not carry `ui`

`observe`, `world`, `map` and `who` all attach `uiStrings(locale)`; `profile` does not.
A client that opened the profile first would have no chrome strings.

*Client fallback:* the profile is never loaded before an observation, and `UI` is kept
from the last response that had one.

---

## 3. Smaller things

- **`doneToYou[].portrait` points at `/art/{id}.png`**, which 404s for any character with
  no rendered art — most of them. Every other portrait field in the API falls back to
  `/api/portrait/{id}.svg`. The client ignores the field and builds the SVG URL itself.
- **`time.phase` is the raw key** (`'dawn'`, `'noon'`) in `observe`, `world` and `map`,
  not a rendered string, so the header clock used to read "day 4 · noon" in Czech. The
  client renders it from its own phase table. Either localise it server-side or keep it
  raw deliberately — but say which.
- **A death gives the player nothing.** After a character dies, `observe`, `profile` and
  `who` all return `401 not_embodied`, so the client cannot name the dead character, the
  day, or the cause. It falls back to a nick cached in `localStorage` and an honest
  admission that it does not know more. `docs/review-play.md` Tier 2 §7 asks for a real
  death screen; a 200 from `/api/me` carrying `{ died: { day, cause }, deeds, memories }`
  would be enough.
- **`exits[].phases` is `0` for anything inside the village**, so "arrival time" is only
  meaningful for the one three-phase road out. The client suppresses the arrival line for
  zero-phase steps. That is fine and is noted only so nobody "fixes" it to `1`.

---

## 4. What the client will do the moment each lands

| Field | What appears |
|---|---|
| `available[].duration` | `DUR` mirror deleted; costs come from the world |
| `available[].blocked` | every closed verb keeps its place with the real reason |
| `self.busy` | travel banner works across devices; progress bar for every occupation |
| `self.employment` | the frame's job line stops saying "no post" |
| `respond` in `available` | the stance buttons stop inferring co-presence |
| `UI_EXTRA` adopted | `public/ui-strings.js` is deleted |

Nothing above needs to be done for the client to work; it is a list of places where the
interface is currently making a defensible guess, and would rather not.
