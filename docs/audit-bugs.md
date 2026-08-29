# Correctness audit — `src/` and `public/index.html`

Read-only audit. Nothing outside this file was modified.

**Tree state:** the working tree changed under me repeatedly during this audit
(`db.ts`, `survival.ts`, `tick.ts`, `engine.ts`, `village.ts`, `estate.ts`,
`server.ts`, and a brand-new `src/world/wages.ts` were all rewritten between
22:14 and 22:59). Every finding below was **re-verified against the live tree at
2026-08-27 23:02**, and line numbers are from that moment. Two earlier defects I
found had already been fixed by other workers while I was writing them up, and
are recorded at the bottom rather than in the list.

**Method.** Every finding marked *confirmed by execution* was reproduced by
actually running the code — a headless run, a direct call, a live HTTP server,
or a scripted probe. Findings marked *reasoning only* were not observed
happening and are labelled as such. Nine of the fourteen are confirmed by
execution.

**Things I checked and found clean** (so you know what the list does *not* mean):

- Coin is exactly conserved. 906 coin in, 906 coin out across 120 ticks, with
  treasury included in the sum, checked tick-by-tick. No path creates or
  destroys money.
- `grammar.ACTIONS` (41), `engine.HANDLERS` (41) and `perception.availableActions`
  agree completely in **both** directions, and every action `native.ts` can score
  has a handler. No orphans either way.
- All 132 translation keys emitted by the engine resolve in both `en` and `cs`.
- Every `/api/...` path the browser client calls exists on the server.
- `observe()` leaks nothing: `present[]` carries only
  `id, name, mind, office, impression, bond`. The 13 existing tests pass.
- The tick never awaits a network call. Node's single thread makes `actInFlight`
  and the `catchUp` loop safe against re-entry; I could not construct an
  interleaving where `execute()` and `tick()` overlap.

---

## 1. Every death crashes the process — `bequeath` is used but defined nowhere

**`src/world/survival.ts:120, :130`**

```ts
export function die(db: DB, characterId: ID, tick: number, cause: string): Bequest | null {
  ...
  const left = bequeath(db, characterId);   // <- not defined, not imported
```

`grep -rn "function bequeath" src/` returns **zero** hits. `Bequest` is likewise
undefined, but it appears only as a type annotation, so type-stripping erases it
and the module loads perfectly — this is the same class as the `estate.ts`
import bug, and it hides the same way.

`die()` is called from three places: `tick.ts` starvation at dawn, `tick.ts`
`ageEveryone`, and the `assault` handler in `engine.ts`. All three throw.

**Failure scenario, confirmed by execution (twice):**

```
$ node --no-warnings src/run.ts --fresh --db data/audit.sqlite --days 25 --quiet
ReferenceError: bequeath is not defined
    at die (src/world/survival.ts:130:16)
    at worldProcesses (src/world/tick.ts:190:20)
    at tick (src/world/tick.ts:57:3)
```

Also reproduced by calling `die(db, 'ch_pell', 5, 'hunger')` directly on a
freshly seeded database.

In the **server** this is worse than in the runner: the throw comes out of
`catchUp()`, which is invoked from a bare `setInterval` in `startServer`, so it
is an unhandled exception and the whole world process exits. From `assault` it
surfaces as a 500 on `/api/act` *after* the fight has already moved food and
coin between the two inventories — a half-applied act with no event and no
intent record.

In an 80-tick run of the current code exactly one character died, so this is not
a corner case; it is the first old age or hunger death, on a live world, with no
warning.

**Confidence: certain. Confirmed by execution.**

---

## 2. No office is ever filled: `electOffices()` is exported and never called

**`src/world/estate.ts:160`** (definition — the only occurrence in the repo)
**`src/world/tick.ts:137, :387-389`**

`electOffices()` carries its own instructions: *"Call this once a day, after
`claim_office` intents for the day have resolved."* Nobody does. The only office
machinery in the tick is `fillVacantOffices()`, which despite its name fills
nothing — it *vacates* the bailiff once, at exactly `world.tick === 8`, and
returns immediately on every other tick.

So from tick 8 onward the bailiff's chair is permanently empty, and with it:

- `levy_tax` — refused, `no_office`
- `public_works` — refused, `no_office`
- the treasury has an inflow and no outflow at all
- `claim_office` becomes a verb that emits an event and changes nothing

**Failure scenario, confirmed by execution.** Seeded world, 80 ticks (20 world
days), current code:

```
offices held: [{"office":"baker"},{"office":"miller"},{"office":"priest"}]   <- no bailiff
treasury: 26.50 at tick 80
claim_office intents: 2 accepted, 0 elections
TaxLevied / PublicWorks / Improved events: 0
```

An earlier 100-tick run under the previous balance made it starker: **all 31
inhabitants claimed the bailiff's office, every claim was accepted, and nothing
happened.**

This is now actively getting worse rather than better: `tick.ts` was wired up at
22:54 to collect weekly dues into the treasury (`DuesCollected` fires) and to
pay office stipends from it — money now accumulates in a purse that has no
holder and no spender. `estate.ts`'s own header names this exact failure as the
reason the file was written.

**Confidence: certain. Confirmed by execution.**

---

## 3. Seeded villagers start with an empty food reserve; newcomers start with five

**`src/seed/village.ts:259-261`**

```sql
... intent_quota, standing, visual_identity_id, controller_token, steward_mode, food_days,
    condition, age_years)
VALUES (?, ?, NULL, 'native', ?, ..., 12, ?, NULL, NULL, 0, 0,
        ?, ?)
                    ^ steward_mode = 0, food_days = 0
```

The schema says `food_days REAL NOT NULL DEFAULT 5` and `survival.ts` sets
`MAX_RESERVE = 7`, with the whole model documented as *"reserve > 0: fed"*. The
seed hardcodes **0** — every villager begins the world already empty and
counting down from the first dawn. The literal `0` reads exactly like a leftover
from before `food_days` was inserted into the column list ahead of
`steward_mode`'s `0`.

**Failure scenario, confirmed by execution.** Fresh world, live HTTP server:

```
ch_pell   (seeded villager)  food_days = 0
ch_p0001  (joined player)    food_days = 5
```

So the thirty inhabitants the world is *about* are permanently five days hungrier
than anyone who walks in the door, and the entire village enters day 1 in
deficit. That is very likely the root of the "everyone works and nothing else
happens" shape of a long run (2210 `Worked` events out of ~2900 acts in one
100-tick run).

**Confidence: certain that the values differ and that 0 contradicts both the
schema default and the model's own documentation. Confirmed by execution.**

---

## 4. A player's chosen age is silently discarded — everyone is 30

**`src/adapter/server.ts:405`** (the `/api/join` INSERT)
**`src/world/engine.ts:695`** (`mapChar`)

`/api/join` accepts `body.age` and writes it into the `age` column. But
`mapChar` reads:

```ts
age: Math.floor(r.age_years ?? r.age),
```

and `age_years` is `NOT NULL DEFAULT 30`, so it is never null and the `??`
fallback can never fire. `db.ts` says so itself: *"The stored real-valued age is
the truth; the integer column is a leftover."* The join writes only the leftover.

**Failure scenario, confirmed by execution.** Live server, fresh world:

```
POST /api/join {"nick":"Auditor2", ..., "age":55}
GET  /api/profile  ->  age = 30

db: ch_p0001  age = 55   age_years = 30
```

Downstream this is not cosmetic: `ageFactor()` (fight odds),
`conditionCeiling()` (how fit you can ever get), `ageEveryone()`'s death roll
above 62, and the dossier handed to the language model all read `age_years`.
Every human and external player is a 30-year-old regardless of what they asked
for, and their `age` column drifts further from the truth every day as
`age_years` ages and `age` does not.

**Confidence: certain. Confirmed by execution.**

---

## 5. "One deed per phase" is not enforced — 30 of 41 actions cost nothing

**`src/world/engine.ts:734, :779`**

```ts
if (actor.busyUntilTick > world.tick) { ... refuse ... }   // :734
...
const byVerb = world.tick + def.duration;                   // :779
if (byVerb > own) world.setBusy(actor.id, byVerb, intent.type);
```

For a `duration: 0` action, `byVerb === world.tick`, and the guard is a strict
`>`. So a moment-long act sets `busyUntilTick` to the current tick, which never
blocks anything. **30 of the 41 actions have `duration: 0`** — including `buy`,
`sell`, `give`, `gift`, `speak`, `hire`, `dismiss`, `lend`, `bribe`, `threaten`,
`accuse`, `set_price`, `levy_tax`, `public_works`, `donate`, `move` within the
village.

`server.ts` states the invariant explicitly: *"Fairness is preserved by physics,
not by the queue: an act sets `busyUntilTick`, so you still get one deed per
phase like everyone else."* That is false for the overwhelming majority of the
grammar.

**Failure scenario, confirmed by execution.** Forty consecutive `speak` intents
from one character, all in tick 0:

```
A) accepted 40 speak acts in tick 0 - busyUntilTick now 0
```

The only thing standing between a player and unlimited acts is
`intent_quota` — 60 at join, reset to 30 each tick (`tick.ts:134`) — which
`types.ts` explicitly says is *"a soft rate limit EXCLUSIVELY against protocol
abuse ... Not a game mechanic."* A native inhabitant gets exactly one decision
per tick. So the effective ratio is 30:1 in the player's favour, enforced by the
anti-abuse throttle rather than by anything in the world.

Related, same code path: `server.ts:645` checks `me.intentQuota <= 0` against a
snapshot of the character taken **before** `await readBody(req)`. A tick landing
in that window resets the quota to 30, so the stale read is permissive. Minor
next to the above, but it is the same missing check.

**Confidence: certain. Confirmed by execution.**

---

## 6. Five declared tables are never written, and the types that describe them are never constructed

Verified by execution — row counts after 80 ticks of a seeded world:

```
claims = 0   goals = 0   houses = 0   chronicle = 0   visual_identities = 0
```

| Table | Status | Consequence |
|---|---|---|
| `visual_identities` | one `UPDATE` (`visual/atelier.ts:247`), **no `INSERT` anywhere** | the update always matches zero rows; `characters.visual_identity_id` is always `NULL`; `VisualIdentity` in `types.ts` is never constructed |
| `claims` | no read, no write; only `PREFIX_TABLE.claim` in `engine.ts` | `messages.claim_id` is always `NULL`, so `Observation.heard[].claimId` is always `null` and `Claim` is dead. "A statement travelling through the world, which may be true or false" does not exist as data — `gossip` writes beliefs directly and skips the claim entirely |
| `goals` | no read, no write; only `PREFIX_TABLE.goal` | `Justification.goalId` is always `null`, so no act in the world is ever attributed to a goal; `Goal` is dead |
| `houses` | no reference at all outside `db.ts` | `characters.house_id` always `NULL`; `House` dead |
| `chronicle` | no reference at all outside `db.ts` | the UI's "Chronicle" tab is the observer event log; the table is pure scaffolding |

Also in this class:

- `native.ts:1017` — `driftNeeds` writes `n.standing = clamp01(1 - self.standing)`
  every phase for every inhabitant. Nothing reads `needs.standing`: `candidates()`
  uses hunger, coin, belonging, intimacy and safety only.
- `queueIntent()` / `pendingCount()` in `tick.ts` are never called, so `pending`
  is permanently empty, tick stage 2 ("intents from external minds") is dead
  code, and `TickReport.externalAccepted` is always 0. The adapter resolves
  intents immediately instead — deliberate per the comment in `/api/act`, but the
  tick's own header still documents the queued stage as live.
- `messages.spoken` is always written as `1` and never read.
- `intent_quota` has three different values in three places: schema default 12,
  seed 12, join 60, tick reset 30.

**Confidence: certain. Confirmed by execution.**

---

## 7. Goods that combat depends on, and two thirds of the recipe book, can never exist

**`src/world/survival.ts:215, :223`** read `carrying.knife` and
`carrying.armour`; `armsOf()` multiplies lethality by 3.4 for a knife and
quarters incoming lethality for armour. This is the load-bearing part of
`resolveFight`, and the header comment builds the whole design around it.

**Nothing in the world produces, gathers, sells or seeds a `knife` or `armour`.**
Grep confirms `knife`/`armour` appear only in `types.ts` GOODS, in `survival.ts`
combat, and (as of 22:56) in `wages.ts` REFERENCE_PRICE. No recipe, no
`GATHERABLE` entry, no seed stock, no `prices` row.

The same check on place kinds:

```
seeded place kinds:  square bakery mill cafe library park granary farm forest church house
RECIPES with no place in the world:  mine, smithy, tavern
priced goods:  bread flour ale wood grain iron tools
```

`ore` and `iron` have no producer (no `mine`, no `smithy`), and `tools` has no
producer either. The world's entire supply of tools is Veska's seeded 6 and of
iron her seeded 12, both finite and both non-renewable. Since
`improvementCost(level).tools = max(0, next - 1)`, **every** improvement from
level 1 upward needs at least one tool, so the building-improvement ladder is
capped by an 18-unit non-renewable stock in one character's inventory — and
becomes permanently impossible once she spends or dies with it.

**Confidence: high. Grep and a live database query, not a full run** — I did not
observe someone failing to buy a knife, because there is nothing to observe.

---

## 8. `buy` and `sell` are offered at places that have prices but no owner, and are always refused

**`src/world/perception.ts:262`** vs **`src/world/engine.ts:1664, :1697`**

`availableActions` offers `buy`/`sell` on the sole condition that the place has
any row in `prices`. Both handlers require `place.ownerId` and refuse with
`no_trader` otherwise. The seed gives `pl_forest` a `wood` price and **no
owner**, so this is not hypothetical.

**Failure scenario, confirmed by execution.** Character moved to The Woods:

```
offered: wait,rest,move,work,gather,buy,speak,...
execute buy -> {"ok":false,"code":"no_trader","reason":"Nobody trades at The Woods."}
```

A player standing in the woods is shown a Buy button that can never work. Under
the pre-22:36 balance this was also the largest single refusal class for native
minds — **44 of 73 refusals in a 30-day run were "Nobody buys at The Woods."**
It is quieter now only because natives currently spend their time elsewhere.

The fix is one clause; the point is that `availableActions` and the handler
disagree about the same precondition, which is exactly the mismatch class this
audit was asked to hunt.

**Confidence: certain. Confirmed by execution.**

---

## 9. With `FAL_KEY` configured, no portrait is ever rendered in the background

**`src/adapter/server.ts:157`** — `if (atelierConfigured())`
**`src/visual/render.ts`** — `provider()` returns `'fal'` on `FAL_KEY` alone

Two different notions of "a renderer is configured" exist and the server picks
the narrower one. `atelierConfigured()` requires `ATELIER_BASE_URL` **and**
`ATELIER_TOKEN`. The repository's own `.env` sets `ATELIER_PROVIDER=fal` and
`FAL_KEY`, with no base URL — so `provider()` is `'fal'`, `POST /api/portrait`
works, and yet the server prints *"Atelier not configured — using procedural
portraits"* and never enqueues or drains anything. The whole `render_queue` /
`drain()` pipeline is unreachable for the provider this repo is actually set up
to use. (Confirmed by reading `.env` plus watching a live server print the
message on boot.)

Two smaller things in the same pipeline:

- `atelier.ts drain()` stores `j.url` — the **remote** URL — via `markQueue`, and
  never downloads the image, directly contradicting `render.ts`'s own header:
  *"the result is DOWNLOADED and kept locally... a village that forgets what its
  people look like is worse than one that never knew."* `renderTo()` downloads;
  `drain()` does not.
- `drain()`'s `UPDATE visual_identities` is the no-op from finding 6.

**Confidence: high, reasoning plus a live boot message.** I did not run a real
render (no wish to spend fal credits during an audit).

---

## 10. `speechConfigured()` can essentially never return false, and defaults to a hardcoded private address

**`src/agent/speech.ts`**

```ts
const LOCAL_URL = process.env.WORLD_LLM_URL || 'http://100.88.13.40:1234/v1/chat/completions';
export function speechProvider(): Provider {
  if (process.env.WORLD_LLM_DISABLED === '1') return 'none';
  if (LOCAL_URL) return 'local';        // <- LOCAL_URL is never falsy
  ...
}
```

`LOCAL_URL` has a non-empty default, so the `if` is unconditional and
`speechConfigured()` is `true` on every machine unless `WORLD_LLM_DISABLED=1` is
set. On any host where `100.88.13.40` is not on the tailnet, every `speak` and
`ask_about` through `/api/act` makes a real fetch with a 30-second
`AbortSignal.timeout`, and then, if `ANTHROPIC_API_KEY` is present, a second
25-second attempt at the cloud — so up to 55 seconds of blocked HTTP request for
one line of dialogue, on a world advertised as "answer in the same breath".

On *this* machine the host is up (I measured 97 ms), so it does not currently
bite here — which is precisely why it will bite somewhere else.

The tick is not affected: it never awaits this. That invariant holds.

**Confidence: certain about the logic, confirmed by measurement that the address
is reachable here and therefore not currently reproducing.**

---

## 11. The language model is handed a number, against this file's own rule

**`src/agent/speech.ts`, `buildDossier`**

The header states: *"No numbers reach the model: it is told that money is tight,
never that they hold eleven coin."* The dossier then opens with:

```ts
`You are ${speaker.name}, ${speaker.age} years old, and you live in this village.`
```

Age is a number, and the system prompt three lines later instructs the model
*"never state a number, price, quantity or sum of money"* — so the prompt
contradicts itself. Given finding 4, that number is also always `30` for any
human or external player.

**Confidence: certain (reading). Low severity.**

---

## 12. The skim path can create goods out of nothing

**`src/world/engine.ts:1527`**

```ts
const made = Math.round(q * effort * 10) / 10;
const skim = skims ? Math.max(1, Math.round(made * 0.25)) : 0;
const delivered = Math.max(0, Math.round((made - skim) * 10) / 10);
```

`skim` has a floor of 1 unit, `delivered` has a floor of 0, and nothing ties the
two together. When `made < 1` the worker walks off with 1 unit while less than 1
was produced, and the `Math.max(0, ...)` on the employer's side absorbs the
shortfall instead of surfacing it. `effortMultiplier` bottoms out at 0.35, so a
recipe with a single-unit output (`smithy: { tools: 1 }`) yields `made = 0.4`,
`skim = 1`, `delivered = 0` — **0.6 tools conjured**.

Currently unreachable in practice, because there is no smithy in the world (see
finding 7). It becomes live the moment one is founded or seeded.

**Confidence: high (arithmetic). Reasoning only — not observed, because the only
recipe that can trigger it has no place in the world.**

---

## 13. Two new files disagree about the same quantity

**`src/world/wages.ts`** (created 22:56, mid-audit) vs **`src/world/survival.ts`**

```
survival.ts  FOOD_VALUE:  bread 3    grain 1.5   flour 1.5   ale 0.5
wages.ts     FOOD_DAYS:   bread 2    grain 1     flour 1     ale 1
```

Two exported tables for "days of food per unit", already inconsistent on all four
goods. `survival.ts ate()` is the one that actually moves `food_days`;
`wages.ts` is the one the price ladder is documented against, so the economy is
being balanced against numbers the simulation does not use. `wages.ts` also
references `test/economy.test.ts`, which does not exist (`test/` contains only
`onboarding.test.ts`).

Flagged rather than filed: this is in-flight work by another worker and may be
mid-wiring. Worth confirming before it settles.

**Confidence: certain that the two tables disagree (reading). Cannot judge intent.**

---

## 14. Small dead references

Low severity, grouped so the list above stays trustworthy.

- **`src/adapter/server.ts:1082` and `:1085`** — `age: me.age` appears **twice**
  in the same `/api/profile` object literal. The second silently wins; harmless
  today, but it is a duplicate key that no linter is catching.
- **`src/agent/native.ts:1053`** — `const justify = (driver: string)` never uses
  `driver`. The four call sites pass `'appeal'`, `'flee'`, `'stand'`, `'answer'`
  and none of them reaches the recorded justification, so every reactive intent
  is indistinguishable in the audit trail.
- **`src/agent/native.ts:880`** — `needsJudgment` lists `'lie'` in its set of
  socially loaded acts. There is no `lie` action in the grammar.
- **Unused imports:** `engine.ts` imports `deathOf`, `desperation`,
  `whatTheyThink` and `clamp` and uses none of them; `perception.ts` imports the
  `DB` type unused.
- **Exported, never called anywhere:** `estate.publicPlaces`, `estate.canAfford`,
  `employment.staffingLevel`, `beliefs.toldAbout`, `beliefs.delusion`,
  `relationships.relationshipsOf`, `relationships.endBond`,
  `relationships.isSymmetricBond`, `nature.natureOrNull`,
  `nature.HUMAN_EFFECTIVE`, `nature.NATIVE_ONLY`, plus `tick.queueIntent` /
  `tick.pendingCount` from finding 6.

  Two of these matter more than the rest: `beliefs.toldAbout` is the *only* route
  by which one character can tell another what is on a shop's shelves, and it is
  never called — so second-hand knowledge of stock never enters anybody's head,
  and `plannedStock` is fed exclusively by first-hand sight. `beliefs.delusion`
  is the measurement that would tell you whether the belief-versus-truth
  separation is doing anything, and nothing measures it.

**Confidence: certain (grep + reading).**

---

## Already fixed while this audit was running

Recorded so nobody re-files them:

- **`estate.ts electOffices` SQL** referenced `propositions.subject_id` and a
  table `truths`; the real names are `subject` and `truth`. I reproduced the
  `no such table: truths` error at 22:44 and found it corrected at 22:47. The
  function is still never called (finding 2).
- **`/api/join` and `last_ate_tick`** — under the pre-22:36 starvation model, the
  join INSERT omitted `last_ate_tick`, so it defaulted to 0 and any player
  joining a world older than 28 ticks starved to death at the next dawn. The
  switch to `food_days` (default 5) removed this.

---

## Suggested order of work

1. Define `bequeath`/`Bequest`, or delete the call. Nothing else matters while
   the first death kills the server. (1)
2. Call `electOffices()` from the daily block in `tick.ts`, and rename or merge
   `fillVacantOffices`. Without it the treasury `tick.ts` just started filling
   has no spender. (2)
3. Seed `food_days` to the schema default rather than 0. (3)
4. Write `age_years` in `/api/join`. (4)
5. Decide what "one deed per phase" means and enforce it in `execute()` rather
   than in the anti-abuse quota. (5)
6. Everything else.
