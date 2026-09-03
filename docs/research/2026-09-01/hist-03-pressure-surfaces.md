# hist-03 — Pressure surfaces: every lever history could pull

**Scope:** a read-only parts list of what an outside force can push in `Living Village` today.
Nothing in the repo was modified. Port 8787 and `data/world.sqlite` were not touched.

**Ground run:** `node --no-warnings src/run.ts --fresh --days 90 --seed 777 --db <scratch>/hist-pressure.sqlite`
→ completed, tick 360, day 91. 5312 acts, 1174 refused (82 % accepted).
**Second run** (`--days 1095`, same seed, `hist-century.sqlite`) reproduces it identically — it is
deterministic — and is quoted only where a longer horizon adds something.

**The headline the rest of this report has to be read against:** the 90-day run ends with
**6 of 34 people alive**. 28 dead: **17 of hunger, 11 of illness**. No war, no levy, no hailstorm
fired. The village killed 82 % of itself in 4.1 game years (`DAYS_PER_YEAR = 22`,
`src/core/types.ts:36`) unaided.

---

## 0. The premise correction, up front

The brief assumed there is no authority above the village. **There is.**
`src/world/warfare.ts` (249 lines) is a complete macro layer — war intensity, a manor that sets a
quota, a bailiff who drafts the list, conscripts who go `away`, news that is not always true,
homecomings with or without plunder — and it is **wired**, at `src/world/tick.ts:267`
(`outsideWorld(world)`, imported line 54). Its own header comment (`warfare.ts:1-31`) says
"THE WORLD ABOVE THE VILLAGE… above it sits a manor and above that a king".

It has simply never fired. See §3.

---

## 1. Economy

### 1.1 What exists and what it is called

| thing | where | shape |
|---|---|---|
| goods | `src/core/types.ts:50-88` | **16**: grain, flour, bread, wood, ore, iron, tools, ale, flowers, book, knife, armour, water, stone, meat, livestock |
| price rows | `prices(place_id, good, price, reference, last_change_tick)`, `src/core/db.ts` | **12 rows, all seeded** (`src/seed/village.ts:509-514`) |
| price band | `World.setPrice`, `src/world/engine.ts:498-515` | hard clamp `[reference × 0.4, reference × 3.0]` |
| a *second*, different band | `src/world/seasons.ts:132-134` | `PRICE_FLOOR_FACTOR 0.7`, `PRICE_CEILING_FACTOR 2.0`, `PRICE_CRISIS_FACTOR 4.0` |
| seasonal price target | `seasonalPriceTarget`, `src/world/seasons.ts:163` | ±25 % on grain/flour/bread only (`SEASONAL_GOODS`, line 137) |
| reference prices | `REFERENCE_PRICE`, `src/world/wages.ts:158-182` | **20 goods incl. meat 2.5, knife 4, armour 25, livestock 90** |
| wages | `SHIFT_WAGE` / `customaryWage`, `src/world/wages.ts:42-69` | per facility kind, 1–4 coin |
| recipes | `RECIPES`, `src/world/engine.ts:4979-5020` | farm, mill, bakery, forest, mine, smithy, tavern, cafe, well, quarry |
| gatherables | `GATHERABLE`, `src/world/engine.ts:5022-5026` | park→flowers, forest→wood, library→book |
| seasons | `src/world/seasons.ts` (919 lines) | two seasons; `turnTheYear` re-sows every farm at year start (line 457) |
| market town | `pl_town` "Meridan Market", region `town`, owner `ch_veska`, 3 phases away | 4 price rows, one keeper with a 220-coin purse |
| granary | `src/world/granary.ts` (870 lines) | capacity, keeper's fee, `PARISH_TITHE = 0.025` (line 100), spoilage, ledger, relief |
| treasury | `world.treasury`, `world.last_levy_tick` | `levy_tax` in, commissions out (`commissions` table) |
| money from outside | `endow()`, `src/world/seat.ts:132` | the **one audited door**; writes an `inflows` row with an `origin` string |

### 1.2 Can anything outside the village take goods out of it, or change a price from outside?

**No, on both counts.**

- **Goods never leave.** Selling at the market town moves stock into Veska Roon's inventory
  (`sell` handler, `src/world/engine.ts:3226-3255`) — she is a character standing in the world.
  There is no export, no tribute, no requisition by anybody but the village's own bailiff, and no
  destruction path except eating and `spoilEverything`. The market town is a **price differential,
  not a foreign economy**.
- **No price can be changed from outside.** Every write to `prices` goes through
  `World.setPrice` (`engine.ts:498`), called from exactly two places: the `set_price` handler
  (`engine.ts:4492`, gated `place.ownerId !== actor.id → not_owner`) and the internal price drift.
  There is no function that takes a place, a good and a price on behalf of a lord, a town, a war
  or a shortage elsewhere.
- **Money has one door in and none out.** `endow()` is the audited inflow (used by the Noir seat
  and by war plunder, `warfare.ts:226`). There is no `divest()`. A tax or tribute paid *out* of the
  village has nowhere to go.

### 1.3 The meat defect, measured

`meat` has **no `prices` row anywhere** — not in the seed, and no code path creates one
(§1.4). The `sell` handler refuses on a null price:

```ts
// src/world/engine.ts:3231-3232
const unit = world.price(place.id, good);
if (unit === null) return { ok: false, code: 'not_bought', reason: `${good} is not bought at ${place.name}.` };
```

Measured at day 87 of the ground run:

| | |
|---|---|
| meat held by living characters | **1028 units** (Hale Dorn 535, Dren Coll 492, Corin Way 1) |
| `FOOD_DAYS.meat` (`wages.ts:211`) | 3 |
| **day-meals locked in that heap** | **3084** |
| people alive to eat them | 6 |
| people who died of hunger over the run | **17** |
| all other food in living hands | 145.5 grain + 15.9 flour + 1.2 bread |
| notional value at `REFERENCE_PRICE.meat` 2.5 | 2570 coin |
| total coin in living purses | **121.7** |

Both farmers *made* it themselves (`self_made`: Hale 581, Dren 537) by slaughtering the herd —
`livestock` alive at day 87: **0**. The village converted its entire animal capital into a good it
cannot trade. Seventeen people starved beside 3084 day-meals.

The heap has exactly three exits today, and all three are narrow:
- `eat` — works, and is why the two owners survived;
- `gift` — native minds do propose food gifts to a starving neighbour
  (`src/agent/native.ts:2004-2029`) but require co-presence, `theirs.reserve < 2` and `inv[give] ≥ 8`;
- `requisition` — the only handler that prices a good from `REFERENCE_PRICE` rather than the
  `prices` table (`engine.ts:3875-3876`), so it *can* move meat. **No native mind ever proposes it**
  (§3.4).

Nine of sixteen goods have no `prices` row at all: **ore, flowers, book, knife, armour, water,
stone, meat, livestock**.

### 1.4 Century-scale degeneration (scope-change question 1)

**Runaway inflation — no. Runaway deflation — yes, and it is already at the wall.**
At day 87, 6 of 12 price rows sit at exactly ratio **0.40** — the hard floor of
`setPrice`'s `reference × 0.4`:

| place | good | price | reference | ratio |
|---|---|---|---|---|
| pl_bakery | bread | 1.8 | 4.5 | **0.40** |
| pl_bakery | flour | 2.4 | 6.0 | **0.40** |
| pl_cafe | bread | 2.0 | 5.0 | **0.40** |
| pl_town | grain | 3.0 | 7.5 | **0.40** |
| pl_town | flour | 3.7 | 9.0 | 0.41 |
| pl_granary | grain | 1.0 | 2.0 | 0.50 |
| pl_mill | grain | 1.4 | 2.2 | 0.64 |
| pl_mill | flour | 3.7 | 5.0 | 0.74 |
| pl_town | iron | 4.4 | 5.0 | 0.88 |
| pl_forest | wood | 1.5 | 1.5 | 1.00 |
| pl_town | tools | 9.1 | 9.0 | 1.01 |
| pl_cafe | ale | 3.8 | 3.0 | 1.27 |

Note also that the world carries **two incompatible bands**: the engine enforces 0.4×–3×
(`engine.ts:501`) while ADR-0008's constants in `seasons.ts:132-134` declare 0.7×–2.0× with a 4×
crisis ceiling. The engine's is authoritative; the constants are decoration used only by
`seasonalPriceTarget`. A separate soft ratchet in `native.ts:1489` stops an owner re-pricing above
`reference × 2.4`.

**Wealth concentrating — yes, but into the treasury, not into a person.**
Day 33: 916.7 coin in 27 living purses, top holder 232.8 (Veska, seeded at 220). Day 87: **121.7
coin in 6 purses against a treasury of 740.1**. The commission mechanism was built precisely so the
treasury would not be a furnace (`db.ts:71-83`) — but with the village dead there is nobody to pay,
so the money supply has simply migrated into a public purse with no spender. This is a *deflationary
sink*, not a hoarder.

**Wealth in the dead — fixed for coin and goods, not for property.** `bequeath`
(`src/world/survival.ts:195-265`) moves coin and inventory to an heir or to the parish; measured
inventory held by the dead at day 87 is **0 rows**. But it does not touch `places` or `livestock`.
See §6.2.

**Resources exhausted and never regenerating — no, for land.** `turnTheYear`
(`seasons.ts:457-497`) re-sows every `kind='farm'` place annually from its hectares, and founded
farms get 1 hectare with the same treatment. Measured day 87: `pl_farm_n` 344/400, `pl_farm_s`
300/300, forest 14/14, well 30/30, quarry 10/10 — everything at or near cap. Land depletion is
seasonal, not permanent.

**Resources exhausted — YES, for metal.** The seed contains **no smithy and no mine** (19 places,
grep count 0). `RECIPES.smithy` and `RECIPES.mine` exist and can never run. So:
- `ore` cannot be produced. `iron` and `tools` cannot be produced.
- The only stock is Veska's seeded 12 iron + 6 tools, plus 4 tools elsewhere.
- Measured at day 87: **iron 0, tools 0, book 0** in the whole village.
- `improve` requires `tools` (`estate.ts:44`, `engine.ts` improve handler `no_materials` branch).
  **The improvement ladder therefore has a finite, non-renewable budget of about ten tools, and
  the run spent it.** Once tools are gone, no building in the world can ever be improved again
  and there is no path back.

**Economic deadlock — yes, and the run is a demonstration.** Bread costs 1.8 at its floor while the
mill has no grain ("The Mill lacks grain", 44 refusals in 33 days); the miller is dead and nobody
can inherit the mill (§6.2); nobody can buy tools to improve anything; and the one large food store
in the village is untradeable.

**A trade dying out with no path back — yes, measured.** Skills at day 87: field 27, timber 9,
milling 8, carrying 5, brewing 3, baking 2. **No smithing, no stonework, ever** — the buildings
don't exist. And the offices: `OFFICES = ['bailiff','priest','miller','baker','none']`
(`types.ts:193`), but `electionDawn` is called only as `electionDawn(world)` with its default
`['bailiff']` (`tick.ts:1015`, `elections.ts:111`). Three villagers stood for **baker** on days
11–13 of the run and **no election was ever counted for it**. Ivo Sarn, the only priest, died at
age 63.8; the office is now permanently vacant. Offices other than bailiff are seed-only titles that
die with their holder.

**Would a hundred years settle it?** It would not get there. The world does not survive **four**
game years. The 1095-day run is at the same 6 survivors by day 87 and is coasting on two farmers
eating meat. The horizon that would settle the *inflation* question is irrelevant while the
*survival* question is answered at day 42.

---

## 2. Population

### 2.1 Can the population change other than by birth and death?

**No. There are exactly two `INSERT INTO characters` statements in the entire source tree:**

| path | what it is |
|---|---|
| `src/world/birth.ts:315` (`bearChild`) | a child born to a pregnancy |
| `src/adapter/server.ts:878` | **a human being creating an account over HTTP** |

There is no immigration, no refugee, no stranger arriving, no vagrant, no pedlar, no soldier
billeted, no family moving in. The `characters` table can only grow by a birth or by a person
outside the computer signing up.

### 2.2 And birth is de facto unreachable

Measured over 91 days with 34 native minds:

| | |
|---|---|
| `pregnancies` rows | **0** |
| `lie_with` intents (accepted or refused) | **0** |
| `kiss` intents | **0** |
| `flirt` accepted / `court` accepted | 29 / 42 (565 court refusals) |
| births | **0** |

`kiss` and `lie_with` are in the grammar (`grammar.ts:147, 156`) and have handlers, but **no native
mind ever proposes either** — the only rung above `court` that `native.ts` proposes is
`proposition` (line 1949, the paid-company path). The ladder `flirt → court → kiss → intimacy` is
open to a human and closed to every inhabitant. In a native-only world **population is
monotonically decreasing**.

### 2.3 The one path that removes people temporarily — and it is good

`warfare.ts` does the thing the brief was hoping for: a conscript is **not deleted**. His
`characters` row stands; `place_id` is set to the sentinel `'away'` and `busy_with = 'army'`
(`warfare.ts:162-163`), employment is closed (line 164), perception hides him, and
`test/people.test.ts:92` asserts a spouse reads "at war" and never a place name. He can be
`serving`, `wounded` or `lost`; `state='lost'` calls `die()` while the village only hears
"nothing is known of Hale" (`warfare.ts:188-195`). Homecoming restores `place_id` and may bring
plunder through `endow()` (line 226).

So **there is somewhere to go**, and the schema for going there is already correct.

### 2.4 Deaths and wounds

| path | file |
|---|---|
| starvation | `starvation(world)` in tick; `die(db,…,'hunger')` |
| illness | `shocks.ts:192`, `die(…,'illness')` — course decided at infection |
| war | `warfare.ts:191`, `die(…,'war')` |
| combat | `combat.ts` via `oneExchange`, steel only |
| old age | `endLife`, `birth.ts:337` |

Injuries are a real table (`injuries`, `combat.ts:74-88`) with severity, pain, `work_penalty`,
`combat_penalty`, visibility, infection risk and a heal tick. **0 rows in the run.**

Measured deaths, ground run: hunger 17, illness 11, war 0, combat 0, age 0. First death day 21,
peak days 37–42 (11 deaths in six days).

---

## 3. Local politics and authority

### 3.1 Is there a power ABOVE the village?

**Yes — `src/world/warfare.ts`, and it is wired.** Its state lives in a table it creates itself:

```sql
-- warfare.ts:44-49
CREATE TABLE outside_world (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  war_intensity INTEGER NOT NULL DEFAULT 0,   -- 0 peace · 1 distant · 2 near
  last_levy     INTEGER NOT NULL DEFAULT -999,
  last_drift    INTEGER NOT NULL DEFAULT 0
);
```

Its four moving parts:

1. **`driftOutside`** (line 81) — once per 7 game-days, `0→1` at p=0.02, `1→2` at p=0.08,
   `1→0` at p=0.15, `2→1` at p=0.30. Emits `WarNews` / `ev.warNears`.
2. **`maybeLevy`** (line 117) — the manor sets a quota `2 + rng.int(2 + intensity)`; the bailiff
   drafts the list, and **his politics are in the code**: he never lists himself, never his
   `parent/sibling/spouse` bonds, and takes the poorest first (`.sort((a,b) => a.coin - b.coin)`,
   line 143). Only native men aged 18–45.
3. **`theWarGoesOn`** (line 177) — weekly per man: p=0.06 killed, p=0.06 wounded (−0.25 condition),
   p=0.10 begins the journey home after 30+ days.
4. **Homecoming** (line 211) — `place_id` restored, p=0.40 of 5–30 coin plunder through `endow()`.

**It has never fired.** Measured at day 87: `war_intensity = 0`, `last_drift = 336`,
`last_levy = -999`, `conscripts` **0 rows**, `LevyCalled` **0**, `Conscripted` **0**,
`ReturnedFromWar` **0**, `WarNews` **2** (a drift that went up and came back). Arithmetic: 12 drift
rolls in 90 days × p=0.02 ≈ **22 % chance war even starts** in a run this long. `maybeLevy` then
needs `chance(0.02 × intensity)` per *tick*, so once lit a levy follows within days — but the
match is almost never struck.

### 3.2 The manor exists as a building and nothing else

`pl_manor` "Hollowell House", `kind: 'manor'`, `owner_id NULL`, 4 work slots
(`seed/village.ts:124`). It has **no recipe**, so nobody can work there; **no occupant**; and
`'manor'` is in `found`'s forbidden set (`engine.ts:4858`) so no one can ever create another.
It is scenery with a door. There is no lord row, no `lords` table, no character whose `office`
places them above the village.

The caste ladder knows better than the world does: `CASTE_KEY` rank 8 = **lord**, rank 9 = **king**,
and the comment says outright "Lord and king are outside this village, and that is deliberate"
(`caste.ts:30-41`). The vocabulary is there; the entity is not.

### 3.3 What the village itself can be commanded to do

| lever | verb | gate | effect |
|---|---|---|---|
| tax | `levy_tax(rate)` | `office === 'bailiff'`, `LEVY_COOLDOWN` | coin → `world.treasury`; every payer gets a targeted event; bailiff loses standing by `levyBite` |
| compulsory purchase | `requisition(from, good)` | bailiff, **and ≥ 20 % of the village at `food_days < 2`** | takes surplus above `14 × household` at **0.7 × REFERENCE_PRICE**, paid from treasury, into `parish` store. Works on **any** good — the only path that ignores the `prices` table |
| relief | `distribute_relief(good, qty)` | office ≠ none, or a place owner | food out of the holder's hands to the hungry |
| public spending | `public_works(place)` | bailiff | opens a `commissions` row that pays wages and buys materials |
| estate of the dead | `dispose_estate(how)` | bailiff | |
| the seat | `elections.ts` | **bailiff only** | 28-tick public window, `claim_office` + `support`, term = 4 game years (`TERM_TICKS = 4·22·4`) |

Ground run: 1 election, opened tick 12, decided tick 40, Mara Teln won with 5 of 17 voices.
`levy_tax` fired **once**; `Taxed` 32 events; treasury reached 740.

### 3.4 The gap that matters most

`requisition` is proposed to a **human** by `perception.ts:579` and to nobody else. Grep for
`'requisition'` in `src/agent/native.ts`: **no match**. Same for `'found'` (native: no match;
offered to humans at `perception.ts:630` when `coin ≥ 80`). An NPC bailiff has an office and does
not know what it is for beyond taxing and commissioning.

---

## 4. War and violence as they exist

**`combat.ts` is not dead code — the report that it "never fired" is about outcomes, not wiring.**
It is imported at `engine.ts:38`, `perception.ts:26`, `native.ts:43`, and `tick.ts:55` calls
`combatUpkeep`. Tables: `brawls`, `brawlers`, `injuries`, `drinks`, `combat_calls`.
Ladder: threaten → shove → strike → brawl, with `defend / fight_back / flee_fight / yield /
intervene`. Capacity is derived every time from food, illness, wounds, age, drink, fatigue and
trade — never stored.

**It produced nothing in 91 days:**

| event | count |
|---|---|
| `Threatened` | **0** |
| `Shoved` | **0** |
| `Struck` | **0** |
| `Assaulted` | 1 |
| `brawls` rows | **0** |
| `injuries` rows | **0** |

Three reasons, each in a specific line:

1. **`shove` needs a fresh insult.** `native.ts:1729-1732` requires an `Insulted` or `Threatened`
   event from the target within 8 ticks. There were none, so the whole pride ladder is
   unreachable.
2. **`threaten` never wins the argmax.** `native.ts:2052-2062`:
   `score = rivalry·0.9 + VENGEANCE·1.1 − riskAversion·0.8 − 0.3`. For the seed's *strongest*
   rivalry (Orin ↔ Bela, 0.6) with Orin's VENGEANCE ≈ 0.05 and risk 0.35 this is **≈ +0.015** —
   positive but far below `move`, `work` and `eat`.
3. **`strike` has no native proposer at all.** Grep `type: 'strike'` in `native.ts`: no match.
   Native minds can reach a real exchange only through `fight_back` after a human shoves them.

**Can a weapon exist in this world? Essentially no.**
`knife` and `armour` are goods with reference prices (4 and 25) and `purposes.ts:213-215` gives
them an `arm` verb. But:
- No recipe produces either. `RECIPES.smithy` makes `tools`, and there is no smithy anyway.
- No `prices` row anywhere, so neither can be bought or sold.
- The **only** creator of a knife in the whole tree is `src/adapter/server.ts:918` — the
  administrator's starting kit.
- `draw_weapon` is gated on `world.stock(self.id,'knife') >= 1` (`perception.ts:313`,
  `engine.ts:1932`), and `oneExchange` reserves single-blow lethality for `stance === 'armed'`
  (`engine.ts:1603`).

So the escalation ladder's top rung is reachable by exactly one account in the world.

**What would "a man went to fight" mean today?** It has a schema and it is a good one: a
`conscripts` row, `place_id = 'away'`, employment closed, perception blind, news that may be
wrong, and a homecoming. **What "the village supplied an army" would mean has no schema at all** —
`requisition` is the nearest shape and it pays *out of the village's own* treasury to its own
people. Nothing can take grain, meat, horses, carts, iron or labour across the boundary.

---

## 5. Religion

Searched honestly. What exists:

| thing | where | state |
|---|---|---|
| a chapel | `pl_church`, `kind: 'church'`, owner `ch_ivo` | real place, 1 work slot, reached **level 3** in the run via public works |
| a priest | `OFFICES` includes `'priest'` (`types.ts:193`); Ivo Sarn seeded with it | **died at 63.8; office now permanently vacant, no election path** (§1.4) |
| a tithe | `PARISH_TITHE = 0.025`, `granary.ts:100, 366-380` | 2.5 % of every private granary deposit — but it goes to owner `'parish'`, i.e. the **common store**, not to the church or the priest |
| a wage | `SHIFT_WAGE.church = 2` (`wages.ts:56`) | unreachable: **`RECIPES` has no `church` entry**, so `work` at the chapel is refused. "No work at The Chapel" — **15 refusals in the first 33 days** |
| a nature | `'devoted'`, `nature.ts:153` | `motivationTilt: { KIN: 0.07, FAITH: 0.05 }` |
| `FAITH` | `MOTIVATIONS`, `types.ts:183` | see below |

### Does anything read `FAITH`? Yes — six places, and all six are charity.

| site | what it weights |
|---|---|
| `native.ts:1965` | `comfort` a neighbour who is lonely or hungry (×0.4) |
| `native.ts:2015` | `gift` food to somebody actually running out (×0.6) |
| `native.ts:2109` | `forgive_debt` (×0.8) |
| `native.ts:2306` | `distribute_relief` (×0.7) |
| `native.ts:2768` | a default when a mind brings its own psychology |
| `goals.ts:167` | a goal score: `STATUS + 0.5 × FAITH` |

**`FAITH` is a generosity coefficient.** It is never about a belief, never about a practice, never
about a place, never about the priest, never about anybody else's faith.

### What the world has to schism about: nothing.

- No `propositions.kind` about doctrine, God, salvation, the chalice, the mass, or a heresy. The
  seven kinds the run actually produced are all material or procedural: `wants_office` (82),
  `has_stock` (32), `stole` (29), `starving` (14), `works_for` (13), `skimmed` (10), `owes` (1).
- No rite, no sacrament, no attendance, no sermon, no congregation. The chapel cannot be *used*
  for anything: no recipe, no verb that names it, no event type mentioning it.
- No `bonds.kind` for a religious tie. Kinds ever created in the run: **spouse, sibling, parent,
  rival, companion**.
- No purpose in `purposes.ts` attaching a good to worship.
- Nothing anybody holds, does, or could do two different ways.

A schism needs two answers to one question. The world contains the question's *building*, its
*title* and a *word for being kind*. It contains no question.

---

## 6. Can the physical village change at all? (scope-change question 2)

### 6.1 Creation

**`found` is the only creator of a `place`** (`INSERT INTO places` appears exactly twice: the seed
at `village.ts:384`, and `engine.ts:4876`). Cost 80 coin. Forbidden kinds: `square`, `manor`,
`retreat`, **`house`** (`engine.ts:4858`). It also lays a two-way `routes` row, so the map really
does grow. Founded land gets a real cap from `FOUNDED_LAND` (`engine.ts:4954-4962`) —
farm 1 ha/100, forest 14/3, well 30/10, quarry 10/2, mine 10/2.

But: **no native mind proposes `found`.** It is offered only through `perception.ts:630` to a mind
with 80+ coin. Measured: **`InstitutionFounded` = 0**, `places` = 19 at seed and 19 at day 91, in
both runs.

### 6.2 Ownership, and what a death does to it

`bequeath` (`survival.ts:195`) moves **coin and inventory only**. It does not touch `places` and
does not touch `livestock`. The **only** line in the tree that changes a place's owner is:

```ts
// src/world/engine.ts:4600  — the seize_collateral handler
run(world.db, 'UPDATE places SET owner_id = ? WHERE id = ?', actor.id, c.collateralPlaceId);
```

A mortgage foreclosure is the sole means by which property changes hands in this world.

Measured at day 87 — **six of the nine owned places belong to dead people:**

| place | kind | dead owner |
|---|---|---|
| The Mill | mill | Orin Vask |
| The Café | cafe | Tovin Ashe |
| The Granary | granary | Bela Ruskin |
| The Lantern House | brothel | Sera Vane |
| The Chapel | church | Ivo Sarn |
| Meridan Market | square | Veska Roon |

Consequences that follow from lines already quoted: nobody can `improve` them (`not_owner`),
nobody can `set_price` there (`not_owner`), `sell` returns `no_trader` because
`world.character(buyerId)` is a corpse with 0 coin, and `hire` is impossible. **Every death of a
proprietor silently and permanently retires a building.**

### 6.3 Destruction, abandonment, change of use

- No `DELETE FROM places` anywhere in `src/`.
- No `UPDATE places SET kind`.
- No abandonment flag, no ruin, no fire, no derelict state. `shocks.ts` damages `yield_pool` and
  livestock condition; it cannot damage a building.
- `places.level` only ever goes up (`raiseLevel`, `estate.ts:98`). There is no decay.

### 6.4 Households

The `houses` table is **empty in every run** (0 rows), `characters.house_id` is **NULL for all 34**,
and no `INSERT INTO houses` exists in the tree. A household is inferred from `bonds` by
`householdOf` (`birth.ts:588`). Since `'house'` is in `found`'s forbidden set, **no new dwelling can
ever be built**, and since bonds close on death (`survival.ts:283`), households end but never begin
except through a marriage the native minds cannot reach (§2.2).

### 6.5 The verdict on structural change

**Churn within a fixed structure.** Nineteen places at 1414 and nineteen places at 1514, with the
same names, the same kinds, the same owners' names on them — several of whom will have been dead
for eighty years. The picture of the village in 1514 is the 1414 picture with fewer people in it.

The one genuine structural verb — `found` — exists, works, lays roads, and has never once been
used, because nobody in the world has been given a reason to want to build anything.

---

## 7. The levers, ranked

Ranked by *how much a push there is worth*, i.e. size of visible consequence per unit of change.
"Visible" means: an inhabitant's behaviour changes and the village can see it happen.

| # | System | Smallest honest intervention point | Push it today → |
|---|---|---|---|
| 1 | **War above the village** | `outside_world.war_intensity` (one integer, `warfare.ts:44`); or call `maybeLevy` directly | **Visible and large.** Named men vanish to `'away'`, employment closes, spouses read "at war", news arrives that may be false, some come home with plunder. The whole apparatus is built and only the die is cold. |
| 2 | **Compulsory purchase** | `requisition` handler, `engine.ts:3860`+ — the `share < 0.2` gate and the bailiff-only gate | **Visible.** The one path that moves any good at `REFERENCE_PRICE` without a `prices` row. This is the shape "an army wants grain" already has. Needs a proposer (no NPC ever calls it). |
| 3 | **Prices** | one `INSERT INTO prices` row, or `World.setPrice(placeId, good, price)` (`engine.ts:498`) — it creates rows | **Visible.** Opens or closes a market instantly. A single row for `meat` unlocks 3084 day-meals. The 0.4×–3× clamp is the only guard. |
| 4 | **The treasury and the levy** | `world.treasury` + `levy_tax` cooldown (`estate.ts:112-127`) | **Visible.** Every payer gets a targeted event and the bailiff loses standing by `levyBite`. A war tax needs no new mechanism — only a reason. |
| 5 | **The granary and relief** | `granary_stores` under owner `'parish'`; `PARISH_TITHE` (`granary.ts:100`) | **Visible.** `parishFeedsTheHungry` reads it every winter tick. Emptying it is a famine; filling it is a rescue. |
| 6 | **Shocks (harvest)** | `sky.brooding` / `HAIL_PER_CENTURY` (`shocks.ts:65`) | **Visible, per-field.** Each farm takes its own share, so one man is ruined and his neighbour is not. Already century-budgeted. |
| 7 | **Illness** | the `p` term in `shocks.ts:217-224` | **Visible.** Was the largest killer after hunger (11 of 28). Contagion is real: `sickHere × 0.03`. |
| 8 | **Land** | `places.hectares`, `yield_cap`, `yield_regen`; `turnTheYear` (`seasons.ts:457`) | **Visible.** But it recovers every spring, so a bad harvest is a bad year and never a lost decade. |
| 9 | **Wages** | `SHIFT_WAGE` (`wages.ts:42`) | Visible slowly. Nothing outside the village can reach it; the table is a constant. |
| 10 | **Offices** | `electionDawn(world, offices)` — pass more than `['bailiff']` | Visible **only if the call site changes** (`tick.ts:1015`). Today priest/miller/baker candidates stand and are never counted: three stood for baker on days 11–13 and nothing happened. |
| 11 | **Population in** | `INSERT INTO characters` (`birth.ts:315` is the only in-world one) | **Would vanish silently as written** — a refugee has no arrival event, no place to be put, no perception entry, and no path except duplicating `bearChild`. |
| 12 | **Combat / violence** | `native.ts:1729` (shove's insult precondition), `native.ts:2052` (threaten's score) | **Silent today.** 519 lines wired to nothing: 0 brawls, 0 injuries in 91 days. Push the war and it still stays silent — nothing connects a levy to a quarrel. |
| 13 | **Weapons** | `RECIPES` needs a `knife`/`armour` producer; `prices` needs a row | **Silent.** No production path, no market, one admin-only knife in existence. `draw_weapon` is unreachable in a native world. |
| 14 | **Religion** | `RECIPES.church` (does not exist); a doctrinal `propositions.kind` (does not exist) | **Silent.** The chapel refuses work 15 times in 33 days. `FAITH` moves four charity scores and nothing else. There is no proposition to disagree about. |
| 15 | **The physical village** | `found` (`engine.ts:4849`); `bequeath` (`survival.ts:195`) for inheritance of property | **Silent.** 0 places founded in 91 days; ownership passes only by foreclosure; 6 of 9 owned places are held by corpses; no place can ever be abandoned or destroyed. |
| 16 | **Goods leaving the village** | *does not exist* | Nothing to push. There is no outflow door to match `endow()`. |

---

## Summary (12 lines)

1. **Economy — pressable but shallow.** 16 goods, only 12 seeded `prices` rows, and no code path outside a place-owner's `set_price` ever creates one; `setPrice` (`engine.ts:498`) *can* mint a row, which is the cheapest real lever in the world.
2. **The meat defect, measured:** 1028 meat = **3084 day-meals** held by two living farmers while **17 of 34 people died of hunger**; `sell` refuses `not_bought` because `meat` has no price row; livestock alive at end: 0.
3. **Deflation, not inflation, is the century risk:** 6 of 12 price rows sit at exactly the `reference × 0.4` hard floor by day 87, and the engine's band (0.4×–3×) contradicts ADR-0008's declared 0.7×–2.0×/4× constants in `seasons.ts:132`.
4. **Iron is terminal.** No smithy and no mine exist in the seed, so ore/iron/tools cannot be produced; measured tools at day 87 = **0**, and `improve` requires tools — the improvement ladder has a finite, unreplenishable budget and this run spent it.
5. **Population — no, it cannot change other than by birth and death.** Exactly two `INSERT INTO characters` in the tree: `birth.ts:315` and an HTTP account signup at `server.ts:878`. No immigration, no refugees, no strangers.
6. **And birth is unreachable:** 0 pregnancies, 0 `lie_with`, 0 `kiss` in 91 days — native minds never propose either rung, so a native-only population only ever falls.
7. **An authority above the village DOES exist:** `src/world/warfare.ts` (249 lines), wired at `tick.ts:267` — war intensity, a manor's quota, a bailiff who drafts the poor and shields his kin, conscripts who go `place_id='away'`, false news, homecomings with plunder via `endow()`.
8. **It has never fired:** `war_intensity 0`, `conscripts` 0 rows, `LevyCalled` 0 — the drift roll is 2 % per game-week, so a 90-day run has ~22 % odds of a war even starting. The manor is a building (`pl_manor`, owner NULL, no recipe, no occupant) and the caste ladder names lord and king as explicitly outside the world.
9. **War and violence — wired, and silent.** `combat.ts` is imported in four files and ran 0 brawls, 0 injuries, 0 `Threatened`, 0 `Shoved`, 0 `Struck` in 91 days: `shove` needs an insult that never happens, `threaten` scores ≈ +0.015 at the seed's strongest rivalry, and `strike` has no native proposer at all. No recipe makes a knife or armour; the sole knife in existence comes from the admin signup path (`server.ts:918`).
10. **What the world has to schism about: nothing.** There is a chapel (level 3), a `priest` office (now permanently vacant — only `bailiff` is ever elected), and a 2.5 % tithe that goes to the parish store rather than the church. `RECIPES` has no `church` entry, so the chapel refused work 15 times in 33 days. `FAITH` is read in six places and every one of them is charity (`comfort`, `gift`, `forgive_debt`, `distribute_relief`); there is no doctrinal proposition, no rite, no attendance, no religious bond kind — no question with two answers.
11. **The physical village cannot change:** `found` is the only creator of a place and no native mind proposes it (0 founded, 19 places at both ends); no `DELETE FROM places` and no change of `kind` exists; the `houses` table is empty in every run and `'house'` is forbidden to `found`; `bequeath` moves coin and inventory but never property, so ownership passes only by foreclosure (`engine.ts:4600`) and **6 of 9 owned places were held by dead people at day 87** — mill, café, granary, brothel, chapel and the market town itself. This engine does **churn within a fixed structure**, not structural change.
12. **Ranked levers, briefest form:** war intensity (1) and `requisition` (2) are the two biggest visible pushes and both already exist; a single `prices` row (3), the treasury/levy (4), the parish store (5), hail (6) and illness (7) all land visibly; land (8) recovers annually so it cannot press a decade; wages (9) and offices (10) need a call-site change to matter; and **six levers vanish silently today** — immigration (11), combat (12), weapons (13), religion (14), the physical village (15), and any export of goods at all (16), which does not exist in any form.
