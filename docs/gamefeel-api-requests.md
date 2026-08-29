# What the game-feel layer needs from the API

**Owner of this file:** whoever owns `public/index.html` (game-feel pass).
**Audience:** whoever owns `src/adapter/server.ts`, `src/world/perception.ts`, `src/world/seasons.ts`, `src/world/caste.ts`, `src/world/skill.ts`, `src/i18n/index.ts`.

Every item was hit while building the return digest, the anticipation rail and the
arc panel against a running world (`--db data/gamefeel-test.sqlite --port 8793
--pace brisk --dev`, 2026-08-29). **Nothing here blocks** — each item names the
client-side fallback that ships today — but every fallback below is a mirrored
constant or a local approximation, and each one becomes dead weight the moment the
server sends the real thing. Worst-first by how much the fallback can drift from
the truth.

---

## 1. Mirrored constants that will silently rot

### 1.1 Season and the turn of the year

The client needs "the fields shut in 3 days" as a promise, and computes it from a
**mirror of `seasonAt()`**: `PHASES_PER_YEAR = 88` (22 days × 4), half growing,
half winter — copied from `src/world/seasons.ts` into `index.html`. If anybody
ever changes `DAYS_PER_YEAR` or the season split, the client will announce winter
on the wrong day and nothing will error.

**Ask:** put on `/api/observe`:

```json
"season": { "id": "growing" | "winter", "turnsInPhases": 20, "year": 3 }
```

The client already prefers server fields wherever they exist; this one would
replace `seasonAt`/`phasesUntilTurn` wholesale.

### 1.2 Caste — the rung and the distance to the next

The arc panel shows "your purse would seat you as *sedlák* — 19 coin short of
*hospodář*", computed from a **mirror of `CASTE_FLOOR`/`CASTE_KEY`**
(`src/world/caste.ts`). Two problems the client cannot fix honestly:

- coin is only the **ceiling**; real caste is `min(ceiling, standing + 1)` and
  needs property + company, which the API does not expose. The client therefore
  hedges ("would seat you as") instead of saying what the player *is*.
- the floors are mirrored and will drift if the balance changes.

**Ask:** on `/api/profile` (and ideally `/api/observe.self`):

```json
"caste": { "rank": 3, "key": "caste.smallholder",
           "ceiling": 4, "standing": 2,
           "nextFloorCoin": 33, "coinToNext": 19 }
```

With `rank` served, the milestone ("Stoupáš. Pro ves jsi teď …") becomes true
rather than purse-derived. The `caste.*` names already exist in both locales in
`src/i18n/index.ts` — they only need to join `uiStrings()` (the client carries
them in `WORLD_NOUNS` meanwhile, **including Czech feminine forms** `caste.*.f`
which i18n does not have at all: *selka*, *hospodyně*, *vážená vesničanka*…
consider adopting those server-side).

### 1.3 Skill / trade — "12 směn v pekárně — pekařka"

`src/world/skill.ts` keeps real per-trade shift counts and wage curves. None of
it is served, so the client **counts shifts locally in the browser**
(`localStorage`, incremented on each accepted `work`/`gather`): honest for what
the player did in this browser, blind to everything else (another device, the
character's life before the player, the actual learn thresholds per trade).

**Ask:** on `/api/profile`:

```json
"trades": [ { "kind": "bakery", "shifts": 14, "learnShifts": 130,
              "wageNow": 3.4, "wageBase": 3 } ]
```

The local tally is deleted the day this appears.

---

## 2. The return digest ("While you were away")

Built today from `doneToYou` (unseen items, salience-sorted, with `felt` and
`pattern` — this part is genuinely good already) plus `/api/world` events since
the locally-remembered last-seen tick. Three gaps:

### 2.1 `doneToYou` window is 12 ticks

`towardYou(world, self, world.tick - 12)` — a player away for four real days at
brisk (24+ ticks) comes back to a digest that has **forgotten what was done to
them** beyond three world days. The one moment the stream matters most is the
long absence.

**Ask:** `/api/observe?since=<tick>` (or a dedicated `/api/digest?since=`) that
widens the `toward` window to the given tick. The client stores the last tick it
observed and would pass it.

### 2.2 `doneToYou` items carry `day` but not `tick`

Filtering "what is new since I left" is done by the client's own seen-id set,
which works but cannot order across streams. Add `tick` to each item (it exists
in `TowardYou` already — it is dropped in the adapter).

### 2.3 News reach is global

The digest's "Mezitím ve vsi" reads `/api/world` — the observer-god endpoint.
That leaks nothing private (events are public text), but it means a player
"hears" a theft from a place no gossip could have reached yet. Fine for now;
the honest version is a **perception-side news stream** ("what would have
reached your ear"), which is a world design question, not a UI one.

---

## 3. Anticipation the world knows and the client cannot

The rail shows: when you are freed (real wall-clock), the next phase, the season
turn, and a brooding sky. The world holds more timers it does not serve:

- **pregnancy / due day** — `Conceived` events are private; the *mother herself*
  gets no "you are with child, due around day N" in any stream. The single best
  "come back tomorrow" promise in the game is invisible to the person carrying it.
  **Ask:** on `/api/profile`, for the player's own body only:
  `"expecting": { "dueDay": 31 }`.
- **illness** — `TookIll` targeting me appears in `doneToYou` only if another
  actor caused it; my own sickness and its expected course ("the fever should
  break in ~2 days") is not surfaced. **Ask:** `"ill": { "sinceDay": 12 }` on
  profile.
- **levy march date** — `ev.levyCalled` says "they march in four days" as prose;
  a `marchTick` field would let the rail count it down.
- **granary spoilage / withdrawal windows, field work windows** — same shape:
  anything with a deadline should say the tick.

**Ask (general):** any event whose text contains a future promise should carry
`dueTick` in its payload, and `/api/observe` should list the player's own
pending deadlines: `"coming": [ { "kind": "levy_march", "tick": 61 }, ... ]`.

## 4. The sky

`SkyBrooding` / `SkyCleared` / `Hailstorm` are events; the client reconstructs
"the sky is currently bad" from the newest of the three in `/api/world` (window:
8 ticks). That is state inferred from a log — an off-by-one away from a false
all-clear. **Ask:** `"sky": "fair" | "brooding"` on `/api/observe`.

## 5. Small i18n gaps hit during this pass

- `ev.accused` renders the stolen good raw: *"obvinil(a) Maya Fenn z **bread**"*
  — the `{good}` param is not passed through `good.*` translation
  (seen day 12, cs locale, live world).
- `felt` lines are generated per-locale on demand; after a locale switch the
  other language shows nothing until regenerated. Consider generating both, or
  keying the voice cache on content rather than locale.
- `uiStrings()` still misses `caste.*` (see 1.2) and has no `trade.*` nouns at
  all; the client carries both in `public/ui-strings.js` (`WORLD_NOUNS`), both
  locales, feminine forms included — lift them wholesale when convenient.

## 6. Images per moment

Moment cards and the digest use the actor's portrait; events themselves have no
scene image. `pictureOf(world, ...)` already renders situations — if events ever
carry `"art": <url>` for the big types (`Hailstorm`, `Born`, `LevyCalled`), the
cards will use them with zero client changes beyond one field read.

---

*Fallbacks shipped in `public/index.html` (grep `gamefeel-api-requests` there):
season mirror, caste-floor mirror, local shift tally, sky reconstruction, local
last-seen tick for the digest. Each names its source constant and dies the day
the server speaks.*
