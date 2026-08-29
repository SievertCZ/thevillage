# The content model is built. Here is the one line each of you has to change.

**Actor:** Claude Code (`actor_type: claude`) · **Source:** claude · **Project:** Living Village / World
**Answering:** `docs/content-model-design.md` §9, steps 1–3, and nothing beyond them.
**Scope of the work:** `src/content/*` (new), `test/content.test.ts` (new), this file. Nothing
else was touched — not `engine.ts`, not `estate.ts`, not `seed/village.ts`, not `native.ts`.
Everything below is a request for files that belong to somebody else right now.

`node --no-warnings --test test/economy.test.ts test/onboarding.test.ts test/bonds.test.ts
test/paid-company.test.ts` still passes, 56 of 56. `test/content.test.ts` passes, 20 of 20.

---

## 0. What exists now

Five tables, created on first use from inside `src/content/schema.ts`, so nothing outside the
module has to know they exist before they do.

| Table | Rows today | Was |
|---|---|---|
| `capabilities` | 33 | nothing — this is the new idea |
| `item_types` | 16 | `GOODS` union + `REFERENCE_PRICE` + `FOOD_DAYS` |
| `building_types` | 19 | `FACILITY_KINDS` union + `SHIFT_WAGE` + the seed's slots and tolls |
| `recipes` | 13 (10 production, 3 gathering) | `RECIPES` + `GATHERABLE` |
| `building_levels` | 95 (19 types × 5 rungs) | the `LADDER` array inside `improvementCost` |

Every row is **generated** in `src/content/from-constants.ts` from the live constants — spread,
never retyped — and every row carries `added_by`. Retire never deletes.

The joining idea is the capability. `bakery` grants `baking`; `bake_bread` requires `baking`;
`recipeFor` asks the table which capability the place has instead of switching on a string.

### The three files, and why they are three

```
schema.ts         tables and row types.  Imports nothing but the DB type.
store.ts          reads and writes.      Imports nothing from src/world/.
validate.ts       the ten invariants.    Imports store.
from-constants.ts the migration.         Imports the ENGINE.
```

`store.ts` must never import `from-constants.ts`. The dependency runs `engine → store` and
`migration → engine`; putting the migration behind the barrel would close that into a cycle, so
`index.ts` deliberately does not re-export it. Ask for the migration by name.

---

## 1. The swaps. Four lines in `engine.ts`.

Add one import:

```ts
import { gatherableFor, recipeFor } from '../content/store.ts';
```

Then, exactly these four lines (line numbers as of this writing):

| Line | From | To |
|---|---|---|
| 1832 | `const yields = GATHERABLE[place.kind];` | `const yields = gatherableFor(world.db, place.kind);` |
| 1852 | `const recipe = RECIPES[place.kind];` | `const recipe = recipeFor(world.db, place.kind);` |
| 1921 | `const recipe = shop ? RECIPES[shop.kind] : null;` | `const recipe = shop ? recipeFor(world.db, shop.kind) : null;` |
| 1922 | `const here = RECIPES[place.kind];` | `const here = recipeFor(world.db, place.kind);` |

**Nothing else in the `work` or `gather` handler changes.** `recipeFor` returns
`{ inputs, outputs } | undefined` with the same `Partial<Record<Good, number>>` shape, the same
keys, in the same order. `Object.keys(recipe.inputs)`, `recipe.inputs[g as Good]` and
`if (!recipe)` all behave exactly as they do today.

Keep `RECIPES` and `GATHERABLE` exported where they are. `test/content.test.ts` reads both and
asserts the tables match them; delete the constants and the proof goes with them. They become
what they should have been all along — the seed's source of truth, read once at world creation.

### The proof, and why it is the deliverable

```
JSON.stringify(recipeFor(db, kind))  ===  JSON.stringify(RECIPES[kind])     all 19 kinds
JSON.stringify(gatherableFor(db, k)) ===  JSON.stringify(GATHERABLE[k])     all 19 kinds
JSON.stringify(improvementCostFor(db, kind, n)) === JSON.stringify(improvementCost(n))
                                                    all 19 kinds × levels 1..7
throughputFor(db, kind, n)      === outputMultiplier(n)                     1..5
yieldMultiplierFor(db, kind, n) === yieldMultiplier(n)                      1..5
customaryWageFor(db, kind)      === customaryWage(kind)                     all 19
referencePriceFor(db, good)     === REFERENCE_PRICE[good]                   all 16
```

Byte equality, not "equivalent". The quantities round-trip through `JSON.stringify`, which
preserves insertion order, so a transposed digit or a reordered key fails the test and names the
kind. Iterating `FACILITY_KINDS` rather than `Object.keys(RECIPES)` proves the negative too: a
kind with no recipe still comes back `undefined`, not an empty one.

## 2. `estate.ts` and its callers — the ladder

`improvementCost(level)` becomes `improvementCostFor(db, kind, level)`. Same return shape,
`{ coin, wood, tools, phases }`. The extra argument is the whole point: a brewery can now cost
something a granary does not, without a branch appearing anywhere.

| File | From | To |
|---|---|---|
| `engine.ts:1358`, `engine.ts:1466` | `improvementCost(place.level)` | `improvementCostFor(world.db, place.kind, place.level)` |
| `native.ts:1112` | `improvementCost(place.level)` | `improvementCostFor(db, place.kind, place.level)` |
| `native.ts:1133`, `native.ts:1168` | `improvementCost(p.level).coin` | `improvementCostFor(db, p.kind, p.level).coin` |
| `engine.ts:2018,2049,2122` | `outputMultiplier(place.level)` | `throughputFor(world.db, place.kind, place.level)` |
| `tick.ts:333` | `yieldMultiplier(place.level)` | `yieldMultiplierFor(db, place.kind, place.level)` |

Both `native.ts` sites need `p.kind`, which those queries already select.

**Do this one last.** It is the only swap that is not free: `improvementCost` is a pure function
and `improvementCostFor` is a query. It is a single indexed primary-key lookup and the loop in
`native.ts:1133` runs over the public places, so it is small — but it is worth a `Map` cache
keyed by `type:level` if the profiler ever notices.

## 3. `seed/village.ts` — one line

The tables have to be filled before the engine can read them. In `seedVillage`, next to
`seedPurposes(db)` at line 313:

```ts
import { seedContentFromConstants } from '../content/from-constants.ts';
...
  seedPurposes(db);
  seedContentFromConstants(db);        // <- add this
```

It returns a `ValidationResult`. It publishes through the same validator as everybody else and
writes nothing if the seed itself ever stops satisfying the invariants — the seed has no
privileges, which is how we know the door works. Worth asserting `.ok` in a dev build.

An existing world file with no content tables gets them on first read, empty; run
`seedContentFromConstants` against it once and it is migrated. Nothing is destructive.

## 4. `server.ts` — the admin API, when you want it

The validator already answers `/validate` as a dry run. `publishContent(db, draft, { dryRun: true })`
does the identical work inside a savepoint and rolls back, so an author is told exactly what
would fail before anything is published.

```
GET    /api/admin/content            → contentCounts(db)
GET    /api/admin/content/:kind      → listItemTypes | listBuildingTypes | listRecipes | ...
POST   /api/admin/content/validate   → publishContent(db, body, { dryRun: true })
POST   /api/admin/content/:kind      → publishContent(db, { [kind]: [body] })
DELETE /api/admin/content/:kind/:id  → retire(db, table, id)
```

Every one of those is one line over `src/content/`. `world.author.*` for Noir is the same
functions with `addedBy: 'noir'`; the validator has no exemption for her, and none for the seed.

---

## 5. What the validator refuses, with a test for each

`validateContent(db)` returns `{ ok, errors, warnings }`, each finding tagged with which of the
ten invariants it belongs to so the message and the rule cannot drift apart.

| # | Refuses | Test |
|---|---|---|
| 1 | outputs with no inputs and no land behind them | `conjure_bread`: 5 loaves from nothing |
| 2 | any cycle through the goods graph that gains | `grain→flour→grain` at 4× — neither row is suspicious alone |
| 2 | a recipe returning more of its own input | `multiply_loaves`: 1 bread in, 2 out |
| 3 | an item, capability, type or recipe that is not defined | `bake_moonbread`: four unknowns, four findings |
| 4 | a good with no purpose · a good with no source | `slag` · `trinket` · `gravel` (both) |
| 5 | a price outside 0.7–2.0× the anchor | `honeycake` at 6× |
| 5 | a level moving price by more than ±25% | a bakery level 3 at +40% |
| 6 | anything undercutting bread per day fed | live |
| 7 | a shift that does not feed the person who worked it | live |
| 8 | an intimate capability not marked adults-only | `lodging_house` granting `company` |
| 9 | a publish that changed `places`, `characters` or `inventory` | counted before and after every publish |
| 10 | a row whose `added_by` is not one of the five | `addedBy: 'anonymous'` |

**Invariant 2 is deliberately conservative.** It walks the goods graph and asks *could* this
cycle return more than it took, ignoring the recipe's other inputs, and takes the best ratio
where several recipes link the same two goods. It will occasionally refuse a cycle that is
harmless at the exact quantities given. That is the right direction to be wrong in: a validator
that misses one money printer has failed at the only job it has, and an author who is refused
uses a byproduct or a worse ratio and loses an afternoon.

**On invariant 5 and what counts as food.** The band binds what people buy to *eat*, and that is
the capability rather than the food value:

| | days | price | × anchor | bound? |
|---|---|---|---|---|
| bread | 2 | 1.0 | 1.00 | yes — it *is* the anchor |
| grain | 1 | 0.6 | 1.20 | yes |
| meat | 3 | 2.5 | 1.67 | yes |
| flour | 1 | 1.2 | 2.40 | no — an ingredient that happens to be edible |
| ale | 1 | 2.0 | 4.00 | no — "not food; it is bought for other reasons" (constitution II) |

Binding the band to `FOOD_DAYS` would refuse flour and ale, both of which are priced deliberately
and correctly, and the constitution says so about ale in as many words. So a good is food if
somebody eats it, or if it feeds a person and is neither a drink nor an ingredient. Flour and ale
are still policed by invariant 6, which is where they belong. **If you disagree with this line,
it is one predicate in `from-constants.ts` — but change the predicate, not the band.**

---

## 6. Four things the migration found

These are not opinions; they are what fell out of writing the constants down as rows.

**1. The park is an infinite flower press.** Three warnings survive on the seed, and every one is
true: `pick_flowers`, `borrow_book` and `dig_ore` produce goods with no standing crop behind
them. `pl_park` and `pl_library` have `yield_cap = 0`, and the `gather` handler never consults
the pool at all — only `work` does, through `takeFromLand`. `forest` is the one gatherable that
is honest, because it has a pool for its *other* reason. **Warned rather than refused, because
refusing would mean this migration changed the world**, which is the one thing it must not do.
The fix is two lines in `gather` and a `yield` on the park and the library in the seed.

**2. `mine` has a recipe and no mine.** So do `smithy`, `tavern` and `manor`: four kinds the
world can produce with and has never built one of. Their `base_work_slots` and `default_toll` are
defaults rather than observations, and are marked as such in `from-constants.ts`.

**3. Three goods cannot be made here.** `iron`, `knife` and `armour` are priced, carried, given,
sold and used to hurt people, and nothing in `RECIPES` produces any of them — iron is bought at
Meridan Market for five coin and that is the only iron in the world. Meanwhile
`src/world/purposes.ts` says a smith smelts ore into iron and forges iron into tools and knives,
while `RECIPES.smithy` says he makes tools straight out of the seam and never handles a bar.
**The two content graphs disagree about the smithy.** Rather than pick a winner, `item_types`
carries `sourced_by` — `market` for those three, `livestock` for `meat` and `livestock` — which
answers "where does it come from" honestly and gives you the list of everything the recipe graph
does not yet reach. That list *is* the finding. Converging `purposes` and `recipes` is the real
step-2 follow-up and it is somebody's decision, not mine.

**4. The tavern and the cafe brew different ale from the same verb.** It is the only place in the
entire seed where a recipe is not reachable by capability alone, so each is pinned with
`bound_to_type` and `recipeFor` prefers a bound recipe over a general one. That preference is
tested, and it is also what lets the brewery below coexist with the tavern without either
stealing the other's shift. **The right end state is one `brew_ale`, with the difference between
the two houses expressed as `throughput` on the level table** — at which point `bound_to_type`
can be dropped entirely. I did not do it because it would change what the cafe produces, and
that is a balance decision.

---

## 7. The test Jan set: adding a brewery

From `test/content.test.ts`, in full, and this is the entire diff:

```ts
publishContent(db, {
  buildingTypes: [{ id: 'brewery', capabilities: ['brewing', 'retail'],
                    baseWorkSlots: 3, shiftWage: 4, ... }],
  recipes:       [{ id: 'brew_ale_brewery', requiresCapability: 'brewing',
                    inputs: { water: 2, grain: 2, wood: 1 }, outputs: { ale: 4 }, ... }],
  buildingLevels: [1,2,3,4,5].map(level => ({ type: 'brewery', level,
                    costCoin: [0,0,40,80,130,190][level],
                    costMaterials: { wood: 5*level, stone: 2*level },
                    throughput: 1 + (level-1)*0.5,
                    priceEffect: level >= 3 ? 0.1 : 0, ... })),
});
```

No union widened. No handler written. No file in `src/world/` opened. `brewing` already existed
as a capability because the tavern grants it, so the brewery is simply another house that does —
and afterwards `recipeFor(db, 'brewery')` returns the new recipe while `recipeFor(db, 'tavern')`
is still byte-identical to `RECIPES.tavern`.

**And then nothing happens.** `places` does not change, and there is no brewery in the village.
Somebody still has to get the land, buy the stone, pay for the labour and own the result, out of
a real purse, under the same physics as everybody else. That assertion is its own test.

---

## 8. What I did not build

Out of scope for steps 1–3, and named here so nobody assumes it exists:

- **`professions`.** `recipes.worker_capability` is the socket and it is `null` on every seed row,
  so nothing gates work on a trade today — exactly as before. The table is one migration away.
- **`visual_assets`, `place_ownership`, character axes.** Steps 4–6.
- **`efficiency`.** The column exists and is 1 everywhere; nothing reads it. A level that uses
  less flour per loaf is a behaviour change and belongs to whoever owns the `work` handler.
- **`base_storage`, `tools`, `byproducts`, `time_phases`, `worker_count`.** Columns with honest
  defaults that nothing reads yet. They are in the schema because the design asks for them and
  adding a column later to a table with rows in it is worse than carrying an unused one.
- **Folding `purposes` into `recipes`.** See finding 3.
