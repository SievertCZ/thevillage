# fix-01-core — simulation core repairs (`src/world/engine.ts`, `src/world/tick.ts`)

Wave of 2026-09-01. Two files touched, nothing else. Every fix was reproduced
before it was made and re-measured after, with a scratch harness
(`scratchpad/probe.ts`, in-memory DB, seed 12345 unless stated) — never
against `data/world.sqlite` or port 8787.

---

## 1. CRITICAL — the scarcity model was purchasable — **FIXED**

**Where.** `engine.ts` `found` handler (the `INSERT INTO places` call, now
~4590) and a new `FOUNDED_LAND` table beside `EDIBLE` (~4700).

**What was wrong.** `found` wrote a place with no acreage and no standing crop,
so `yield_cap` fell to the column default of 0 — and 0 is exactly how this world
says *unbounded*. `extracting` at `engine.ts:2559` therefore evaluated false and
`takeFromLand` never drew the land down.

**Change.** The insert now writes `hectares`, `yield_pool`, `yield_regen` and
`yield_cap` from a table that mirrors `src/seed/village.ts`: a farm is one
hectare (100 sacks standing, no trickle, re-sown by `turnTheYear` like the
seeded fields), woodland 14/regen 3, a well 30/10, a quarry 10/2, a mine the
quarry's numbers. Anything not on the list is a building, not ground, and keeps
a pool of 0.

**Evidence** (`probe.ts found`, farm bought for 80 coin, then 12 shifts):

| | before | after |
|---|---|---|
| founded farm row | `hectares 0, pool 0, cap 0, regen 0` | `hectares 1, pool 100, cap 100, regen 0` |
| 12 shifts yielded | 75.7 grain | 75.7 grain |
| standing crop after | `pool 0 / cap 0` (never moved) | `pool 24.28 / cap 100` |
| founded forest | `pool 0, cap 0, regen 0` | `pool 14, cap 14, regen 3` |
| founded bakery | `cap 0` | `cap 0` (correct — a building has no crop) |

The 13th shift on the founded field is now refused with `land_spent`, exactly as
on North Field.

---

## 2. HIGH — commission ids collided and discarded a whole phase — **FIXED**

**Where.** `engine.ts` `PREFIX_TABLE` (~747): added `com: 'commissions'`.

**What was wrong.** With no table to prime from, `nextId('com')` restarted at
`com_00001` on every process start, so the first `public_works` after a restart
inserted over an existing commission and threw `UNIQUE constraint failed`.

**Evidence** (`probe.ts com`, file-backed DB, second `new World(...)` after
`com_00001` is on disk):

| | before | after |
|---|---|---|
| `nextId('com')` after restart | `com_00001` (collision) | `com_00002` |
| `public_works` with `com_00001` present | `THREW UNIQUE constraint failed: commissions.id` | `ok` |

**Handoff — `src/adapter/server.ts:135` (not my file).** The throw was swallowed
by the caller there, which abandoned the rest of the dawn phase: wages,
starvation, spoilage, relief and births all went undone that morning. The
collision is fixed, but a handler that can throw should not be able to take a
phase with it. That caller wants a try/catch per act (or per phase step) that
records the failure and continues.

---

## 3. HIGH — two live wage paths paid the same shift twice — **FIXED**

**Where.** `tick.ts` — the dawn `employmentDay(...)` block in `worldProcesses`
(was line 385) is removed, replaced by the comment that says why; the
`employmentDay` import is gone with it.

**Decision.** *The shift is authoritative* (`work` at `engine.ts:2641`, `tend` at
`engine.ts:2857`). Three reasons, written into the file:

- `wages.ts` is denominated in **coin per shift**, and every price in the world
  is solved backwards from that table. A per-day settlement was measuring
  against a number that does not exist.
- A shift is the only moment the world knows what the work *was* — a day at the
  forge is not a day in a field — and it is the only moment a wage in kind can be
  paid out of the heap that was just lifted, which is what feeds a hungry man on
  a broke master's land.
- The arrears already accrue there: a master who cannot find the coin still gets
  his `WagesMissed` and his `unpaid_days`, so the unpaid-wages spiral the dawn
  block was written for is reachable without it.

What is genuinely lost is the idle employer who never acts and is never in
arrears — and that is now correct rather than missing: nobody worked, so nothing
is owed. An employer who wants to settle anyway still has the `pay_wages` act,
which `wagesDue` gates to once every four ticks and which shift payments keep
satisfied.

**Evidence** (`probe.ts wages`, 8 days):

| | before | after |
|---|---|---|
| wage events | 89 | 98 |
| from the automatic dawn settlement (`process = 1`) | **35** | **0** |
| ledger `ch_dren -> ch_m16` | payments at t0–t3 with no shift behind them | every payment has a shift in the same phase |

The remaining up-to-8-per-day for one employment is four shifts each reporting
one settlement in two events (`WagesPaid` for the part covered in kind,
`WagesMissed` for the shortfall). That is one payment per shift, reported
honestly.

---

## 4. HIGH — no age gate on cognition — **FIXED**

Two halves, because the design puts them in two places.

**Half one — the boundary (`engine.ts`, in `execute`).** A new `AGE_GATE` table
just above `execute` and a check beside the busy/co-presence preconditions. It
lives there and not in the affordance list because that is where authority is
(ADR-0007): it has to hold for a person in a child's body exactly as it holds
for a native mind.

- **12** (`WORKING_AGE`, the number `canWork` has stated since it was written
  and which had never had a caller) for the acts that need a body: `work`,
  `tend`, `steal`, `assault`. `tend` is included because it is a hired shift
  paying a wage — leaving it out would have let a three-year-old water the herd
  for 2 coin.
- **18** (`ADULT_AGE`) for the acts that are a place in the parish:
  `claim_office`, `support`. An office and a voice at the count are the
  franchise.
- Everything else stays open: a child may walk, rest, eat, speak, gather
  flowers, buy bread and be given things.

**Half two — cognition (`tick.ts`, stage 3).** `MINDED_AGE = 3`: below it a
native mind does not `decide()` at all. Needs still drift — a metabolism is not
a mind — so an infant still grows hungry, can starve, be grieved for and be
inherited from. It simply has no intentions the world can execute.

**Half three, which the gate made necessary — `childrenAreFed` (`tick.ts`).**
Nothing in this world had ever fed a child. Under-twelves stayed alive *by
working fields at eight months old*, which is precisely how the missing gate
stayed invisible: cognition was standing in for a parent. Closing the gate
without this would have starved every child born inside nine days (a newborn
starts with `food_days = 2` and `burnADay` takes one every dawn).

`keptBy` in `birth.ts` has existed since households did and had **never been
called**. It answers exactly the right question — whose larder does this child
eat from, household first, then any parent outside it — so at dawn, after
`burnADay` and before the world counts who has run out, every living child under
`WORKING_AGE` whose reserve is below a day is fed one unit from the first
keeper's store that holds one. Out of a real store or not at all: a family with
nothing feeds nobody, and then the child goes hungry with them, which is the
pressure and the reason the parish keeps a common store.

**Evidence** (`probe.ts infant`, a child born at the granary, 12 phases):

| | before | after |
|---|---|---|
| intents taken | 12: `rest, speak, move, work, work, eat, work, work, move, move, eat, speak` | **0** |
| where it ended up | `pl_cafe` — walked away from where it was born | `pl_granary` — where its mother was standing |
| infant `work` / `support` | `ACCEPTED` / `ACCEPTED` | `too_young` / `too_young` |
| child of 8 `work` / `steal` / `claim_office` / `support` | `ACCEPTED` / — / — / `ACCEPTED` | all `too_young` |
| adult `work` / `support` | `ACCEPTED` | `ACCEPTED` (unchanged) |

`test/birth.test.ts` now passes 8/8 (it failed at line 114 on exactly this — a
newborn does not follow its mother about).

---

## 5. HIGH — the player starved holding food — **FIXED**

**Where.** `engine.ts` `EDIBLE` (~4700) and the `eat` handler (~2280), plus a
new `CRUMB` constant and `mealOf` helper beside `takeFromLand`.

**What was wrong.** Two things at once. `EDIBLE` was `['bread','meat','ale']`
although `FOOD_DAYS.grain = 1`, `canEat('grain')` is true, `native.ts`'s own
`FOODS` list includes grain and the parish hands grain out as relief — so
cognition reached for a meal the engine then refused. And the handler asked for
a whole unit, while almost nothing in a bag is a whole number: a toll takes 0.45
of a shift, damp takes a twentieth of a heap every morning, a wage in kind is
paid in whatever the reference divides into.

**Change.** Grain is on the list, last, because nobody eats raw wheat while
there is bread. Eating now takes `min(1, stock)` and nourishes in proportion;
`ate` stays the single writer for whole units and `mealOf` does the fraction
against the same `MAX_RESERVE` cap. `CRUMB = 0.05` is the floor below which a
holding is rounding dust, not a meal.

**Evidence** (`probe.ts eat`):

| | before | after |
|---|---|---|
| 4 grain, reserve −3 | `no_food: has nothing to eat`, reserve stays −3 | ate 1 grain, +1 day, reserve −2 |
| 0.6 bread, reserve −3 | `no_food`, bread untouched | ate 0.6 bread, **+1.2 days**, reserve −1.8, bread 0 |

The relief comment in `tick.ts` that still asserted "grain is not food any more"
was corrected: the bread-and-meat-first order stands, but for the right reason
(two and three days a unit against grain's one), not a false one.

---

## 6. MEDIUM — deaths were placeless — **FIXED**

**Where.** `tick.ts` — the age-death emit in `worldProcesses` (~315) and the
starvation emit (~346). The childbirth `Died` at the bottom of `bornToday`
already carried `mother.placeId` and was left alone; the `Died` emissions in
`engine.ts`, `combat.ts` and `shocks.ts` already carried a place.

**Change.** Both now emit the place the character was standing in. Dying does
not move anybody, and `characters.place_id` survives `die()`, so it is a lookup.

**Evidence** (`probe.ts diedPlace`, one man starved at the café, the rest of the
village aged to 95, 15 days):

before — every `Died` row `place_id = NULL`. After:

```
Died ch_m17   (ev.diedAge)    place_id = pl_farm_s
Died ch_hale  (ev.diedHunger) place_id = pl_cafe
Died ch_sela  (ev.diedAge)    place_id = pl_cafe
Died ch_veska (ev.diedAge)    place_id = pl_forest
Died ch_mara  (ev.diedAge)    place_id = pl_bakery
...
```

---

## The famine (`test/chain.test.ts:345`) — diagnosed, **not** an engine defect

The standing assertion is "only 13 of 34 were alive at day 44 — a quiet village
of corpses is not a working chain", with a mean food reserve of −2.68 days at
day 31 while 1170 units of meat sat untradeable in two men's hands. Reproduced
exactly on seed 12345 before the fixes.

**The cause is that meat has no market anywhere in the world.** Trade needs a
`prices` row at the place (`buy` refuses `not_sold`, `sell` refuses
`not_bought`), and `src/seed/village.ts` seeds price rows for bread, flour,
grain, ale, wood, iron and tools — and **none for meat**. Native cognition only
ever re-prices goods that already have a row (`native.ts` iterates the place's
existing `sold` list), so no owner ever opens the line. Meanwhile
`PORTIONS_PER_BEAST = 600` and the two seeded beasts turn into ~1160 units of
meat — about 3500 day-meals, a hundred days of food for the whole village —
inside eleven days, all of it in the two landowners' personal inventory, where
the only ways out are `gift`, `give`, `distribute_relief`, `store` or theft.

That is a seed/content gap plus a native-cognition gap. Nothing in `engine.ts`
or `tick.ts` is wrong about it: "a price row is what makes a good tradeable
here" is the deliberate rule that stopped the woods being a mint.

**The run, on the test's own seed** (`probe.ts famine`, seed 20260827, 44 days,
after the fixes):

```
day 11: 34 alive, mean reserve  2.45, bread 13 flour 65 grain 272 meat 1162
day 22: 33 alive, mean reserve -0.51, bread 60 flour 57 grain 179 meat 1148
day 33: 30 alive, mean reserve -2.17, bread 20 flour 53 grain 408 meat 1121
day 44: 18 alive, mean reserve -2.73, bread  8 flour 40 grain 257 meat 1093
FINAL 18/34 alive (53%; the assertion wants > 55%)
causes: hunger 8, illness 8
trades by good: ale 22, bread 86, flour 58, grain 49   —  meat: none, ever
price rows:     ale 1, bread 2, flour 3, grain 3, iron 1, tools 1, wood 1
Dren Coll holds 549 meat · Hale Dorn holds 543 meat
fields at day 44: North Field 0/400, South Field 0/300
```

Two beasts, slaughtered twice in the whole run, produced 1092 portions — about
3300 day-meals — and not one of them ever changed hands for coin. Eight people
starved beside it. The second strand is the fields: both stand at zero by day
44, so the year's crop is genuinely spent and there is nothing coming in; that
is the design working (`FieldsShut`), and it is what makes the immobile meat
fatal rather than merely untidy.

The assertion still fails, but the village went from the audit's 13/34 (38%) to
18/34 (53%) with nothing tuned — it is now one death short of the threshold.

**What I deliberately did not do.** Meat is absent from the loose-spoilage list
in `tick.ts` (`grain, flour, bread`), so a meat hoard costs its owner nothing —
which is the same argument the grain comment makes. I left it alone: the single
`looseSpoilage` rate is calibrated for grain ("a fifth of a private hoard over a
winter"), meat is far more perishable, and picking a meat rate is exactly the
number-tuning I was told to write up instead of do. It would also make the
famine *worse* rather than better — it destroys food instead of moving it.

**The fixes did move the famine, substantially**, without anything being tuned
(seed 12345, day 30, same code path either side):

| | before | after |
|---|---|---|
| mean food reserve | **−2.68 days** | **−1.46 days** |
| meat held village-wide | 1170 | 301 |
| grain held | 268 | 325 |
| bread held | 10 | 52 |
| alive | 28/34 | 28/34 (all six deaths are illness, not hunger) |

Most of that is defect 5: a village that may eat porridge is a different village.

**Recommendations (not done, not mine):**
1. Seed a meat price — the pasture or the granary is the natural counter — so
   the beast that is "the capital" can be turned into anybody else's dinner.
2. Let native cognition open a price line for a good it holds a glut of and has
   no row for; today an owner can only move a price that already exists.
3. Give meat its own spoilage rate, faster than grain's, once someone owns the
   balance question.

---

## `npm test` — 10 failures before, **9 after**, none new

Full run, 222 tests, 213 pass / 9 fail, 18m30s.

**Fixed by this wave (1):**
- `test/birth.test.ts` — *a child arrives, with two parents and a name of its
  own*. Was failing at line 114 because the newborn walked out of the room it
  was born in. birth.test.ts now passes 8/8 on its own as well.

**Still failing, and not mine (8)** — all the stale granary seed from
2026-08-29, and the failure text says so in as many words: `102.5 !== 2.5`,
`The granary is full to the beams`, `the whole estate is in the common store`,
`nobody_hungry` vs `nothing`:
- `test/estate.test.ts` ×3 · `test/seasons.test.ts` ×4 · `test/granary`-shaped
  assertion in the winter test ×1.

**Still failing, diagnosed above (1):**
- `test/chain.test.ts:355` — *theft is rare because people can eat*. Now reads
  `seed 20260827: only 18 of 34 were alive at day 44`, against the audit's 13 of
  34. Five more people live and the threshold is 19; the remaining gap is the
  meat market, which is not in my files.

**New failures introduced: none.**

One caveat on the run: three other agents were editing `src/adapter/*`,
`src/serve.ts`, `public/**`, `src/llm/qwen.ts` and `src/agent/voice.ts` while it
executed. Every adapter and author test passed, and all nine failures are in the
world simulation, so nothing here is attributable to their work in flight.

---

## Also worth knowing

- **`employmentDay` in `src/world/employment.ts` now has no caller.** Its
  `restless` half was never read by `tick.ts` even before this change.
  `settleWages` is still used by the `pay_wages` act. Nothing is dead-coded away
  by me; it is simply unreferenced from the tick now.
- **`MINDED_AGE` is declared in `tick.ts`** and would be better beside
  `WORKING_AGE` in `birth.ts` with the rest of what an age means. That file
  belongs to someone else this round.
- **`childrenAreFed` emits no event.** A new event type needs an i18n key and
  `src/i18n/` is not mine. It is currently a silent mechanic, which this
  codebase rightly dislikes.
- **A child's smaller appetite is not modelled.** `childAppetite(age)` exists,
  has no caller, and `ate` books whole units, so a fed child gets a full unit.
- **The courtship verbs are still gated only by the affordance list.**
  `perception.ts:514` checks `self.age >= 18` for `flirt` and `:536` for the
  brothel, but that is a suggestion, not the boundary. In `execute` only
  `proposition` (`engine.ts:3990`) checks age, and it checks **both** sides.
  `flirt`, `kiss`, `lie_with` and `court` have no age precondition at all, so a
  human or an external mind can reach them through `/api/act` regardless of
  either party's age. I did not extend `AGE_GATE` to cover them: it gates the
  actor only, these need both sides, and the brief treated them as already
  handled. It is a one-table change for whoever owns the follow-up, and it
  should be done.
- **Affordances and the boundary now disagree for children.**
  `availableActions` still offers `work`, `steal`, `claim_office` and `support`
  to an eight-year-old, which the engine now refuses with `too_young`. Harmless
  (the boundary holds) but it will read as a broken button in the client.
  `perception.ts` is nobody's file this round.
