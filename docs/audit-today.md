# Correctness audit — the modules written 2026-08-28

**Actor:** Claude Code (`actor_type: claude`) · **Source:** claude · **Project:** Living Village / World
**Date:** 2026-08-28, 16:16 · **Scope:** `seasons.ts` `granary.ts` `livestock.ts` `birth.ts` `skill.ts`
`seat.ts` `retreat.ts` `purposes.ts` `src/content/*`, and the day's heavy edits to `tick.ts`
`survival.ts` `engine.ts` `relationships.ts` `perception.ts` `native.ts` `db.ts` `village.ts` `server.ts`.

**Nothing under `src/`, `test/` or `public/` was changed.** All probes are scratch files outside the repo.

**Tree state.** `engine.ts` grew from 4018 to 4123 lines while I was reading it, so somebody is still
working. Every finding below was **re-executed against the tree at 16:16** and line numbers are from
that moment. Re-check them before applying a patch.

**Method.** Static cross-reference plus execution. Findings marked **[run]** were reproduced by
actually running the world or calling the function; findings marked **[read]** were verified by
reading the producer and the consumer side by side but not observed happening.

**Baseline runs** (`seed 20260827`, fresh `:memory:` world):

```
22 game-days:  30 of 34 alive,  4 starved,  305 shifts worked
30 game-days:  14 of 34 alive, 19 starved, 384 sacks still standing in the fields
node --test test/*.test.ts:  167 pass, 2 fail
  ✖ bread is baked, and it is baked more than once, on every seed
      "the oven was lit 4 times in 44 days; the bread chain is not running"
  ✖ theft is rare because people can eat  "105 thefts in 44 days"
```

Those two failing tests are the symptom. §1 and §2 are the cause.

**Not repeated here.** `docs/audit-unwired.md` (earlier today) already documents `seat.ts`,
`retreat.ts`, the four missing granary verbs, `seasonalPriceTarget`, the clearing/water verbs and the
unread `purposes` graph. I confirmed all of them still hold at 16:16 — `granary_stores` does not even
exist as a table after a fresh seed, and `clearings` has 0 rows after 30 days — and I do not restate
them. §36 and §37 are the *new* consequences of those gaps.

---

## Ranked summary

| # | What | Where | Consequence |
|---|---|---|---|
| 1 | `ate()` falls back to 1 day for any good | `survival.ts:100` | grain is still food; the whole FOOD_DAYS change is inert; you can eat iron |
| 2 | Land calibrated in sacks, eaten in day-meals | `seasons.ts:25`, `village.ts:56` | the bread chain costs 87% of all labour; the oven runs 8 shifts a year |
| 3 | Every ladder bond is created as `lover` | `engine.ts:1183` | nobody in this world can marry, or be a friend; duplicate bonds pile up |
| 4 | `kinOf` counts a spouse as kin | `relationships.ts:941` | married couples are refused every rung as incest; no wife can conceive |
| 5 | Natives propose `intimacy`, a verb that does not exist | `native.ts:1300` | the fourth rung is unreachable for every native, forever, undamped |
| 6 | `setPrice` bands against the stale seeded reference | `engine.ts:482` | bread cannot go below 1.8; a field shift feeds 2.2 days, not the constitutional 4 |
| 7 | `donate` to an ownerless place destroys coin | `engine.ts:4057` | 40 coin left a world of 1000 with no declared burn |
| 8 | `skim`'s floor of 1 exceeds what the shift made | `engine.ts:2148` | employer gets 0 flour, worker gets 1, 0.3 minted from nothing |
| 9 | `gift` with no `qty` moves nothing and buys real feeling | `engine.ts:2807` | free affection +0.28, desire +0.22, unlimited, no stock required |
| 10 | Errand work pays the landowner no toll | `engine.ts:2115` | hire one hand and strip a rival's field for free |
| 11 | Invariant 1 merges four maps, so a negative input passes | `validate.ts:206` | an authored recipe can mint bread out of bread |
| 12 | `drawsLand` disables `from_nothing`; the replacement is a warning | `validate.ts:221` | unbacked extraction publishes and runs unbounded |
| 13 | `repay` hard-codes a 20-phase loan term | `engine.ts:3724` | a 30-day loan repays 107 instead of 143 |
| 14 | `keepOwed` runs every phase and never advances the clock | `tick.ts:217` | 33 missed "months" in 10 game-days |
| 15 | Livestock neglect: a per-day drop applied per phase | `livestock.ts:227` | a beast dies 4 days after the last tending, not a week |
| 16 | `demand_repayment` can never resolve a target | `engine.ts` gate | the handler is dead; a loan cannot be demanded |
| 17 | `abandon_journey` is not a grammar action | `server.ts:733` | a traveller is pinned on the road with no way out |
| 18 | `publish` given an event id where it wants a place id | `engine.ts:1231` | a witnessed infidelity reaches nobody; gossip can never start |
| 19 | `gossip` stringifies an id pair into one subject | `engine.ts:1235` | beliefs about `"ch_a,ch_b"`, a person who does not exist |
| 20 | `applyConsequences` passes `string[]` where `emit` wants edges | `engine.ts:1195` | `Bond` events record 0 causal edges — `why()` returns nothing |
| 21 | Refusal roles invert when the asker is the unwilling one | `relationships.ts:1852` | the person who was asked is recorded as the suitor and loses standing |
| 22 | `/api/character` is unauthenticated and returns `controllerToken` | `server.ts:951` | full takeover of any player's body |
| 23 | `maybeConceive`'s guard misses pregnancies with no event | `relationships.ts:2308` | a woman can carry two children at once |
| 24 | Retreat narration names everyone in the room | `perception.ts:260` | the one privacy guarantee in the world, defeated in prose |
| 25–37 | smaller, listed below | | |

---

## 1. `ate()` gives a day of food for *anything*, so nothing the FOOD_DAYS change was for actually happened **[run]**

**`src/world/survival.ts:100`**

```ts
const worth = FOOD_VALUE[what] ?? 1;      // FOOD_VALUE = FOOD_DAYS  (survival.ts:58)
```

`wages.ts:173-188` is the declared single authority and it says, in as many words:

> Grain is for BREAD and for BEASTS. Flour is an ingredient. Neither is a meal, and taking them off
> this list is what makes the mill and the oven load-bearing at last.

```ts
export const FOOD_DAYS: Record<string, number> = { bread: 2, meat: 3, ale: 1 };
```

The `?? 1` puts grain straight back. And `engine.ts:1877` still offers it:

```ts
const preferred = intent.params.good ? (String(intent.params.good) as Good) : null;
const order: Good[] = preferred ? [preferred, 'bread', 'meat', 'grain'] : ['bread', 'meat', 'grain'];
const found = order.find((g) => world.stock(actor.id, g) >= 1);
```

There is a third copy of the same fact in `native.ts:254` (`FOODS = ['bread','meat','grain']`), which
agrees with the engine and not with `wages.ts`.

**Evidence.** In one game year (22 days, seed 20260827) the village ate:

```
grain 312 meals    bread 39 meals    meat 0
```

89% of all eating in this world is raw wheat. Then the counterfactual — the same run with
`FOOD_DAYS.grain` and `.flour` set to `0`, i.e. the design exactly as `wages.ts` writes it:

```
baseline   30 of 34 alive,  4 starved
grain = 0   4 of 34 alive, 30 starved
```

**The `?? 1` fallback is the only thing holding this world up.** Remove it without doing §2 first and
the village is extinct inside a game year.

**And it is not only grain.** `validateShape` does not check that a `good` param names a real good,
so the `preferred` slot accepts anything:

```
eat wood   ok=true  reserve -3 -> -2
eat stone  ok=true  reserve -2 -> -1
eat iron   ok=true  reserve -1 ->  0
eat book   ok=true  reserve  0 ->  1
```

A starving man is fed by a lump of iron. Any external mind can submit this today.

**Smallest fix.** `survival.ts:100` → `const worth = FOOD_VALUE[what] ?? 0;`, have `ate` return 0 and
`eat` refuse when `worth <= 0`, and derive the `order` at `engine.ts:1877` from
`Object.keys(FOOD_DAYS)` instead of a hand-written list. **Do §2 in the same change or the village
dies.**

---

## 2. The land is calibrated in sacks and the mouths are counted in day-meals **[run]**

**`src/world/seasons.ts:25-27`** and **`src/seed/village.ts:56-57`** both state the calibration:

```
34 people x 22 days a year   =  748 sacks eaten a year
7 hectares x 100             =  700       <- one hectare short, on purpose
```

That equation says **one sack = one day of eating**. It was true when grain was food. It is not true
of the bread chain, which is now supposed to be the only route from a field to a meal:

```
1 farm shift ->  3 grain
3 grain      ->  2 flour        (mill)
2 flour + 1 water + 1 wood -> 4 bread   (bakery)
4 bread      ->  8 day-meals    (FOOD_DAYS.bread = 2)
```

So **1 sack = 2.67 day-meals**, and 748 day-meals needs 281 sacks, not 748. Seven hectares yield
1 867 day-meals — 2.5× the target. The land is not one hectare short; it is two and a half times
over-provisioned, and the "deliberately short" comment is measuring the wrong thing.

**The number nobody derived is the labour.** Per 8 day-meals the chain costs:

```
1 reap + 1 mill + 1 bake + 0.5 forest (1 wood) + 0.33 well (1 water)  =  3.83 shifts
748 day-meals / 8 = 93.5 chains x 3.83                               =  358 shifts a year
```

`skill.ts:44-46` records the measured labour supply — *"824 shifts across 34 people over two game
years"* — i.e. **12 shifts per person-year, 412 for the whole village**. Feeding the village through
the bread chain therefore costs **87% of every shift anybody works**, leaving ~54 shifts a year for
stone, ore, tools, ale, water, herding, company and building.

Eaten as raw grain the same 748 day-meals cost 249 farm shifts — 60% of labour — which is why the
world limps along on grain and the oven is decorative. Measured, one game year:

```
farm 217 shifts   mill 20   well 19   forest 26   bakery 8
```

Eight bakery shifts a year. `test/chain.test.ts:92` already says so out loud: *"the oven was lit 4
times in 44 days; the bread chain is not running."*

**This is not a bug in one file.** It is the calibration constant that has to be re-derived: either
the chain gets shorter/cheaper (one shift, not three-and-a-fraction, per unit of bread), or the day
is longer in shifts, or a sack is worth fewer meals. Pick one deliberately and write the arithmetic
down, because three other modules already assume the old 1-sack-1-day equivalence and will need the
same edit:

- `granary.ts` `totalFood` / `allFood` / `daysOfEatingLeft` / `rationFor` / `sacksForTheWinter`
  all price grain at 1 day and flour at 1 day (flour is really 4 day-meals through the oven);
- `seasons.ts` `harvestOutlook` returns `short = mouths * 22 - crop`, comparing day-meals to sacks,
  and reports `short: 48` on a fresh world that is actually 1 100 day-meals in surplus;
- `tick.ts:809` `parishFeedsTheHungry` hands out **grain** as relief, which under `FOOD_DAYS` is
  worth nothing at all (see §36).

---

## 3. Every bond the intimacy ladder forms is a `lover`, whatever was earned **[run]**

**`src/world/engine.ts:1183`**

```ts
case 'bond': {
  const kind = String(c.bond ?? c.bondKind ?? 'lover');
```

The producer, `relationships.ts:1585-1592`, has no `bond` and no `bondKind`:

```ts
| { kind: 'bond'; a: ID; b: ID; advance: BondKind; strength: number; publicKnowledge: boolean; causes: ID[] }
```

The field is `advance`. Both alternatives are `undefined`, so `kind` is **always** `'lover'`.
`c.strength` two lines down *is* read correctly, which is exactly what hides it: the bond has the
right strength and the wrong kind.

**Scenario, executed.** Pell and Maya, unrelated, mutually attracted, no prior bond. They climb the
real verbs `flirt → court → kiss → lie_with`. `checkProgression` returns `{advance:'companion'}`.
The world writes:

```
bonds now: [{ kind: "lover", strength: 0.6 }]      <- a companion was earned
Bond events: [{ text_key: "ev.bond.lover" }]
```

Repeat `lie_with` twelve more times:

```
bonds: [{ kind: "lover", n: 9 }]
Bond events: [{ text_key: "ev.bond.lover", n: 9 }]
```

**Nine open duplicate `lover` bonds between the same two people**, because unlike `maybeAdvanceBond`
(`engine.ts` ~1002, which does `UPDATE bonds SET until = ?` first) this branch never closes the
superseded row. And the pair is a fixed point: `bondBetween` reads `lover`, `checkProgression`
proposes `betrothed`, the engine writes `lover` again. **Nobody in this world can ever be betrothed,
married, or a friend.** `companion` — friendship, the one bond that asks for nothing — is
unreachable in both directions.

`c.causes` (the "why did they marry walks back to the flowers" chain built at
`relationships.ts:928-934`) is discarded on the same line.

**Smallest fix.** `const kind = String(c.advance ?? 'lover');`, and end any existing bond between the
pair before inserting, as `maybeAdvanceBond` does.

---

## 4. A spouse counts as kin, so married couples are refused every rung as incest **[run]**

**`src/world/relationships.ts:939-943`**

```ts
export function kinOf(db: DB, characterId: ID): ID[] {
  return getBonds(db, characterId)
    .filter((b) => b.kind === 'parent' || b.kind === 'sibling' || b.kind === 'spouse')
```

`kinOf` is the absolute gate in both `attemptRung` (`:1804`) and `nextRung` (`:2353`).

**Executed**, on the seeded married couple Mara Teln / Dren Coll (`village.ts:492`):

```
kinOf(mara) includes dren?  true
attemptRung flirt     -> blocked
attemptRung court     -> blocked
attemptRung kiss      -> blocked
attemptRung intimacy  -> blocked
nextRung(mara, dren)  -> { offered: null, reasonKey: "bond.block.kin" }
```

`bond.block.kin` renders as "They are kin." (`i18n/bond-strings.ts:41`). A husband cannot touch his
wife, and the village tells him it is because they are related.

Downstream: `maybeConceive` is only called from `intimacyConsequences`, so **no married couple can
ever conceive**. `birth.ts:390-397` defines `conceptionChance('married') = 0.22`, `'bonded' = 0.16`,
`'casual' = 0.12` — only the `'paid'` arm is ever called (`engine.ts` proposition handler). The other
three are dead. And every married native's INTIMACY need can only be discharged outside the marriage
or at the Lantern House: the engine actively drives spouses to infidelity.

**Smallest fix.** Split blood kin from the household — `bloodKinOf` (parent, sibling) for the two
romance gates; leave `kinOf` with `spouse` where it is used for inheritance.

Note this is currently *masking* a second defect: `checkProgression:893` derives its stage from a
single `bondBetween` row, and a `spouse`/`rival`/`enemy` bond falls through to `stage = 'none'`,
whose rule advances to `companion` — i.e. it would propose demoting a marriage to a companionship,
and `engine.ts` ~1002 would close the spouse bond to do it. **Fix both in the same change**: return
`null` from `checkProgression` when `bond.kind` is not on the ladder.

---

## 5. Natives propose `intimacy`, which is not a verb this world has **[run]**

**`src/agent/native.ts:1300`**

```ts
const offer = nextRung(world.db, self, o, world.tick);
const step = offer.worldMayAct ? offer.offered : null;
...
out.push({ type: step, params: { to: o.id }, ... });
```

`nextRung` returns a member of `RUNGS = ['none','flirt','court','kiss','intimacy']`. `grammar.ts` has
`flirt` (:131), `kiss` (:132), `lie_with` (:141), `court` (:145) — the private rung's verb is
**`lie_with`**. Executed:

```
grammar knows "intimacy"?  false
validateShape({type:'intimacy'}) -> { ok:false, code:"unknown_action" }
```

`execute` runs `validateShape` before the handler lookup, so `engine.ts` `intimacy: rungHandler(...)`
is dead code and only `lie_with` is reachable.

**Why it does not self-correct.** `refusedBefore = recentActs(...)` (`native.ts:1297`) counts only
`accepted = 1` rows. A rejected intent never registers, so the damper is permanently `damp(0, 1.4) =
1`: the pair re-proposes the same impossible act every phase they stand together, forever, burning a
decision each time. Perception already does the translation correctly one file over
(`perception.ts:478`: `add(step.offered === 'intimacy' ? 'lie_with' : step.offered)`); native does not.

**Smallest fix.** `type: step === 'intimacy' ? 'lie_with' : step,` (keep `driver: bond:${step}`).

---

## 6. Two price bands, and the one that wins is the stale one from the seed **[run]**

**`src/world/engine.ts:482`**

```ts
setPrice(placeId, good, price, byActor = false): number {
  const meta = this.priceMeta(placeId, good);
  const reference = meta ? meta.reference : price;
  const bounded = Math.max(reference * 0.4, Math.min(reference * 3, price));
```

`tick.ts` ~456 computes the *constitutional* band — and its comment says exactly what this is for:

> The reference the constitution sets, not whatever the seed happened to write. A bakery that had
> drifted to a reference of seven was charging eleven for a loaf and calling it arithmetic.

```ts
const reference = REFERENCE_PRICE[r.good] ?? meta.reference;   // bread -> 1
const ceiling = reference * (scarce ? 4 : 2);
const floor = reference * 0.7;
const next = Math.max(floor, Math.min(ceiling, ...));
world.setPrice(place.id, r.good, next);     // <- and then setPrice re-bands it
```

The fix was applied to the drift and not to the writer. `prices.reference` is written once by the
seed and never updated (the `DO UPDATE SET` at `engine.ts:486` omits it), so the bakery's `reference`
is still **4.5** (`village.ts:464`) while `REFERENCE_PRICE.bread` is **1**. There is a third copy of
the numbers in `seasons.ts:132-134` (`0.7 / 2.0 / 4.0`), which the engine's `0.4 / 3` also
contradicts.

**Executed on a fresh world:**

```
REFERENCE_PRICE.bread = 1   constitutional band 0.7 .. 2.0
setPrice(0.7)  -> 1.8       <- floor is 4.5 x 0.4
setPrice(1.0)  -> 1.8
setPrice(20)   -> 13.5      <- ceiling is 4.5 x 3
```

**Bread cannot be priced at its own reference.** Its real floor is 1.8, 2.6× the constitutional floor,
and a single `set_price` call reaches 13.5 — "a loaf at eleven should mean a historical event, not a
Tuesday" is reachable in one act.

**What that costs.** After 30 days the cheapest loaf in the world is 1.8:

```
a 2-coin field shift buys 1.11 loaves = 2.22 days fed
test/economy.test.ts:172 asserts "about four"
```

The wage table's entire anchor — *"a day of the poorest work buys two loaves, which is four days of
eating… that margin is deliberately narrow"* (`wages.ts:20-24`) — is halved in the running world, and
the test cannot see it because it checks the constants and not the prices.

Meridan Market is worse: `village.ts:477` prices grain at 7.5 with reference 7.5, so its floor is 3.0
while the drift's ceiling is 1.2. **Town grain is pinned at 3.0 for ever**, 5× the constitutional
reference, and the drift silently fails to move it every noon.

**Smallest fix.** Have `setPrice` band against `REFERENCE_PRICE[good] ?? meta.reference` and import
`PRICE_FLOOR_FACTOR`/`PRICE_CEILING_FACTOR` from `seasons.ts` in both places, so the three copies
become one. Separately, the seed's `price()` helper should write `REFERENCE_PRICE[good]` into the
`reference` column rather than the opening price.

---

## 7. `donate` to an ownerless place destroys coin, undeclared **[run]**

**`src/world/engine.ts:4055-4057`**

```ts
world.addCoin(actor.id, -coin);
if (place.ownerId) world.addCoin(place.ownerId, coin);
```

`grammar.ts:178` types `to` as a **place**, and the seed has ownerless ones — the woods, the well, the
square, the park. `test/economy.test.ts:81` counts declared burns only from
`'Improved' | 'InstitutionFounded' | 'PublicWorks'`; this emits `Donated`.

**Executed:**

```
woods owner = null
donate 40 -> ok    total coin 1000 -> 960    delta -40.0
event emitted: Donated  (not counted by declaredBurns)
```

This is the exact shape of the bug `economy.test.ts` was written for — the ownerless-seller mint —
on the other side of the ledger. It does not fail the test today only because no native ever chooses
it; a player or external mind can do it now.

**Smallest fix.** Refuse before the debit: `if (!place.ownerId) return { ok:false, code:'no_owner', … }`
— or route it to the treasury with `addToTreasury`.

---

## 8. Skimming mints goods when a shift produces less than one unit **[read]**

**`src/world/engine.ts:2148-2153`**

```ts
const skim = skims ? Math.max(1, Math.round(made * 0.25)) : 0;
const delivered = Math.max(0, Math.round((made - skim) * 10) / 10);
world.addStock(employment.employerId, g as Good, delivered);
if (skim > 0) world.addStock(actor.id, g as Good, skim);
```

`skim` has a floor of one **whole unit** while `made` can be well under one, and `delivered` is then
clamped at 0 — the clamp swallows the shortfall instead of failing.

**Scenario.** The mill: `{grain:3} → {flour:2}`, `outputMultiplier(1) = 1`. A resentful hand has
loyalty `l = -0.35`, so `effortMultiplier(l) = 0.35` and `skimChance(l, 0) = 0.325` — the resentful
worker is exactly the one who skims.

```
made      = round(2 x 0.35 x 10)/10 = 0.7
skim      = max(1, round(0.175))    = 1
delivered = max(0, round(-0.3))     = 0
```

The employer's 3 grain are consumed, the employer receives **0 flour**, the worker walks off with
**1**. 0.3 flour created from nothing, and the wage was paid. Same arithmetic at the smithy
(`{ore:2, wood:1} → {tools:1}` → worker takes 1 tool, worth 6 coin, employer gets none).

**Smallest fix.** `const skim = skims ? Math.min(made, Math.max(1, Math.round(made * 0.25))) : 0;`

---

## 9. A gift of nothing buys real affection and real desire **[run]**

**`src/world/engine.ts:2807-2816`, `:2854`**

```ts
const qty = Math.max(0, Math.round(num(intent.params.qty, 0)));
if (!good && coin <= 0) return { ok:false, code:'nothing', … };   // fires only if `good` is ABSENT
if (good && qty > 0 && world.stock(actor.id, good) < qty) { … }   // skipped when qty is 0
...
react(world, to.id, actor.id, { kind:'gift', good: good ?? 'coin', qty: qty || 1, … })
```

`good` and `qty` are both optional in the grammar. With `good` present and `qty` absent, every stock
movement is skipped and `react` is still called with a fabricated `qty: 1`.

**Executed** — Pell holds **zero** flowers:

```
gift {to: ch_maya, good: flowers}  -> ok = true
giver still holds 0   receiver holds 0
Maya's feeling toward Pell: affection 0.28, desire 0.22, familiarity 0.39
```

`desire` is a rung requirement in `attemptRung`, `gift` has `duration: 0`, and the only limit is the
intent quota (30/phase). A suitor can climb the ladder on phantom bouquets without owning a flower.

**Smallest fix.** `if ((!good || qty <= 0) && coin <= 0) return { ok:false, code:'nothing', … };`

---

## 10. An errand harvest hands the landowner's whole crop to a third party, toll and all **[run]**

**`src/world/engine.ts:2115`** (errand path)

```ts
world.addStock(onErrand.employerId, g as Good, q);      // no toll
```

versus **`engine.ts:2262-2270`** (the ordinary unhired path), 150 lines later:

```ts
const toll = place.ownerId && place.ownerId !== actor.id ? clamp01(place.toll) : 0;
const ownerCut = q * toll;
if (place.ownerId && ownerCut > 0) world.addStock(place.ownerId, g as Good, ownerCut);
```

The hired path is safe because `engine.ts` ~2023 guarantees `employment.employerId === place.ownerId`.
The errand path has no such guard: it fires precisely when the worker is at a place his master does
*not* own.

**Executed.** Orin (mill owner) is out of grain; he employs a hand at the mill; the hand walks onto
Hale's North Field (`toll 0.45`, `village.ts:88`) and works:

```
errand work ok = true
grain:  orin 0 -> 3    hale (landowner) 3 -> 3    hand 2 -> 2
```

Hale's standing crop was drawn down by 3 and he received **nothing** — less than the 1.35 a random
gleaner would have left him. Any facility owner can strip a rival's fields for free by hiring one
carrier. (The errand path also skips `effort`, `skim` and the skill multiplier, so it always yields
the full base quantity.)

**Smallest fix.** Apply the same toll split at `:2115` that `:2262` applies.

---

## 11. Invariant 1 cannot see a negative input **[run — verified by the content agent]**

**`src/content/validate.ts:206`**

```ts
for (const [g, q] of Object.entries({ ...r.inputs, ...r.outputs, ...r.byproducts, ...r.tools })) {
  if (!(q > 0)) errors.push(err(1, 'non_positive_quantity', r.id, …));
```

The four maps are merged into one object, so a good named in both `inputs` and `outputs` is checked
once and the **later spread wins**. `inputs.bread = -5` is shadowed by `outputs.bread = 1`.
`from_nothing` (`:215`) does not catch it either — it tests `sum(inputs) <= 0`, and one extra positive
input makes the sum positive.

```
recipe aaa_evil: inputs {bread:-5, flour:10}, outputs {bread:1}, boundToType 'bakery'
validateSet -> ok = true, errors = [], warnings = []
```

At runtime `engine.ts` ~2093 checks `world.stock(source, g) < q` — `stock >= -5` is always true — and
then `addStock(source, 'bread', -(-5))` **adds** 5. Every bakery shift mints 6 bread for 10 flour,
and `boundToType: 'bakery'` makes it *the* bakery recipe.

**Smallest fix.** Iterate the four maps separately instead of merging them.

## 12. `drawsLand` switches off `from_nothing` and the replacement is only a warning **[run]**

**`src/content/validate.ts:215-228`** — `if (outs > 0 && ins <= 0 && !r.drawsLand)` raises the error;
the `unbacked_extraction` replacement is (a) a **warning**, so `publishContent` commits it, and (b)
skipped entirely when `granting.length === 0`.

```
buildingType 'dump' grants 'scavenging', yields: null
recipe r_free: inputs {}, outputs {bread:10}, drawsLand true
validateSet -> ok = true, warnings = ["unbacked_extraction"]
```

And at runtime a `dump` instance has `yield_cap = 0` (the `places` default), so
`extracting = inputs.length === 0 && yieldCap > 0` is **false**, `takeFromLand` returns the full 10
with no pool and no `land_spent` refusal. Unlimited bread from an empty building.

**Smallest fix.** Promote it to an error and drop the `granting.length > 0` precondition.

---

## 13. `repay` computes interest from a hard-coded 20-phase term **[read]**

**`src/world/engine.ts:3724`**

```ts
const owed = amountDue(c.principal, (world.tick - (c.dueTick - 20)) / 4);
```

`lend` writes `due_tick = world.tick + days * 4` where `days` comes from the intent (default 5), and
`contracts` has no opened-tick column — so `repay` *guesses* 20 phases. Algebraically
`daysHeld_computed = daysHeld_actual − days + 5`.

- 100 coin lent for 30 days, repaid on the due date: correct 142.9, computed **107.1** — the creditor
  is shorted 35.8 with no error.
- 100 coin lent for 1 day, repaid on time: computed 107.1 instead of 101.4 — the debtor is overcharged.
- A 30-day loan repaid immediately: `daysHeld = −25`, clamped to 0 — principal back, no interest.

**Smallest fix without a schema change.** Read the tick of the `Lent` event, whose payload already
carries the contract id.

---

## 14. Child support is charged four times a day and the clock never advances **[run]**

**`src/world/tick.ts:217`** calls `keepOwed(world)` in the consequences block with **no phase guard**,
and `recordMissed` (`birth.ts`) bumps `missed_months` without touching `last_paid_tick`, so
`supportDue`'s `? - last_paid_tick >= MONTH_PHASES` stays true for ever.

`MONTH_PHASES = round(88/12) = 7` phases = 1.75 days. The charge fires every phase.

**Executed** — one acknowledged support opened at tick 0, ten game-days:

```
missed_months = 33          (a "month" is 1.75 days; ~5 were due)
standing 0.45 -> 0.2775
KeepUnpaid events: 12       (every 3 phases, for ever)
```

The good news: the **increment** fix works — the total is exactly `-0.15 × judgementOf('stranger')
= -0.1725` and the cap holds. The bad news is the cadence: a ramp meant to take three game-months
completes in about one day; `missed_months` grows without bound and is rendered to the village
(`ev.keepUnpaid` `months: 33` on a ten-day-old world); and the event fires every three phases for
ever.

**Smallest fix.** Guard `keepOwed` with `if (world.time().phase !== 'dawn') return;` and have
`recordMissed` advance `last_paid_tick` by `MONTH_PHASES`.

## 15. Livestock neglect: a per-day drop applied every phase, compounding **[run]**

**`src/world/livestock.ts:224-236`** — `livestockDay` is called from `tick.ts:190` **every phase**.
Growth is in phases (`MATURE_PHASES = 29`), so that is right for growth. The neglect arm is not:

```ts
const drop = 0.06 * Math.ceil((neglected - NEGLECT_GRACE_PHASES) / 4);
const now = Math.max(0, b.condition - drop);
```

`drop` is written as "0.06 per **day** past the grace", and it is subtracted afresh, every phase,
from an already-reduced condition. The loss is quadratic.

**Executed**, beast tended at tick 0 and never again:

```
tick  8  (2.00 d)  cond 0.720   <- grace ends
tick 10  (2.50 d)  cond 0.600
tick 12  (3.00 d)  cond 0.480
tick 14  (3.50 d)  cond 0.240
tick 16  (4.00 d)  cond 0.000   DEAD
```

The comment says *"long enough that one missed day is forgivable and a forgotten week is not."* A
week is never reached: the beast dies **four days** after the last tending. In the 30-day baseline
run, `beast_2` — one of only two head in the world, and 40% of the year's meat by the seed's own
reckoning — died of neglect at tick 48.

**Smallest fix.** Either guard the neglect arm with `if (tick % 4 !== 0) …` so it runs once a day, or
make the drop a fixed per-phase decrement (`0.015`) instead of a per-day total.

---

## 16. `demand_repayment` can never find a target **[run]**

`grammar.ts:87` marks it `requiresCoPresence: true` with `params: [K('contract')]`. The shared gate
(`engine.ts` ~801) resolves the target as `to ?? target ?? who ?? from` — **all four absent**:

```
demand_repayment { contract: 'con_00001' } -> { ok:false, code:'no_target', reason:'No such character.' }
```

It is the only co-presence verb in `ACTIONS` with no character parameter. The whole handler is dead
code, and the one social pressure that makes a loan collectable does not exist. This is the same
shape as the `from` bug the gate was widened for — a gate that misses a case.

**Smallest fix.** Set `requiresCoPresence: false` and check presence inside the handler against the
contract's `debtorId`.

## 17. `abandon_journey` is unreachable, so a traveller is pinned on the road **[run]**

**`src/adapter/server.ts:703, :726, :733`** — `validateShape` runs first and `abandon_journey` is not
in `ACTIONS` (`grep -rn "abandon_journey" src/` matches only these two server lines):

```
getAction('abandon_journey') -> null
validateShape(...) -> { ok:false, code:'unknown_action' }
```

So line 703 always returns first, the `type !== 'abandon_journey'` guard at 726 is always true, and
the `JourneyAbandoned` block at 733-748 is dead. A player who sets out on the 3-phase walk to Meridan
gets `409 on_the_road` on every act and `400 unknown_action` on the escape hatch the code's own
comment promises. `public/index.html` never sends it either.

**Smallest fix.** Add the verb to `grammar.ts` `ACTIONS` (duration 0, no params, private).

---

## 18. A witnessed infidelity reaches nobody: `publish` is given an event id where it wants a place id **[read]**

**`src/world/engine.ts:1231`**

```ts
if (c.known) publish(world, 'unfaithful', String(c.unfaithful ?? ''), null, 1, eventId);
```

`publish`'s signature (`engine.ts:1037-1046`) is `(world, kind, subject, object, value, placeId, exclude, chance)`
and its body is `for (const w of world.charactersAt(placeId))`. `charactersAt('ev_00114')` returns `[]`.

The truth is set, and **not one witness learns it**. The four people who literally watched are told
nothing, and gossip about it can never start, because `gossip` requires the teller to hold the belief.
The comment directly above the line — "When it is known, the village may say so" — never happens.

**Smallest fix.** Thread the place through `applyConsequences` (the rung handler has `actor.placeId`)
and pass it in the `placeId` slot.

## 19. `gossip` stringifies an id pair into one subject **[read]**

**`src/world/engine.ts:1235`** — the producer declares `about: [ID, ID]`:

```ts
sawThat(world, String(c.teller), 'unfaithful', String(c.about ?? ''), null, Number(c.strength ?? 0.5));
```

`String(['ch_ada','ch_cal'])` is `"ch_ada,ch_cal"`. A proposition is created about a character that
does not exist, a witness is given a confident belief about it, and `world.character(held.subject)`
downstream returns `null`, so the rendered line names nobody. Every gossip about infidelity is
addressed to a phantom.

**Smallest fix.** `String((c.about as ID[])[0] ?? '')`, matching the `infidelity` case above it.

## 20. Causal edges are silently dropped for everything a consequence emits **[run]**

**`src/world/engine.ts:1195` and `:1244`** pass `eventId ? [eventId] : causes` to `emit`, whose
parameter is `{ parentId: ID; kind: CausalEdgeKind; weight?: number }[]` and whose body is
`for (const c of causes) { if (!c.parentId) continue; … }`. A bare string has no `.parentId`, so
every edge is skipped with no error. Same at `finishCommission` (`[causeEventId]`).

**Executed** — a `Bond` event produced by the ladder:

```
Bond event ev_00005   causal edges: 0
```

`why(bondEventId)` returns `[]`. The world cannot say why a couple became lovers or why the chapel
was built — precisely the guarantee `emit`'s own doc-comment claims. Note the *other* branch
(`: causes`) is correctly typed, so this only bites on the normal path.

**Smallest fix.** `eventId ? [{ parentId: eventId, kind: 'triggered_by' as CausalEdgeKind, weight: 1 }] : causes`,
and the same at `finishCommission`.

## 21. Refusal roles invert when the *initiator* is the unwilling one **[read]**

**`src/world/relationships.ts:1851-1863`**

```ts
if (!wAsker.willing || !wAsked.willing) {
  const refuser = !wAsked.willing ? asked : asker;
  const suitor  = refuser.id === asked.id ? asker : asked;
  return refuse(db, suitor, refuser, rung, tick, ctx, base, refuser.id === asked.id ? wAsked : wAsker);
```

If the asked is willing but the **asker** is not, `refuser = asker` and `suitor = asked` — the person
who never acted becomes the suitor. Inside `refuse` that means the `RungRefused` event is emitted with
`actorId: suitor.id` (the target), the target takes the `rungRefused` penalty (`desire −0.14·press`,
`respect −0.02·press`) toward the person who asked *them*, and a `reputation −0.02 − pressed·0.02`
consequence lands on somebody who propositioned nobody in public.

**Scenario.** Dren (married, `commitmentBrake ≈ 0.4`) attempts `kiss` with Maya in the square with
witnesses. `wAsked(Maya) = 0.52` passes; `wAsker(Dren) = 0.31` fails. Output: a `RungRefused` whose
actor is **Maya**, Maya's desire toward Dren −0.14, and a public standing loss for **Maya**.

**Smallest fix.** Keep the suitor pinned to the initiator:
`return refuse(db, asker, refuser, rung, tick, ctx, base, !wAsked.willing ? wAsked : wAsker);`

---

## 22. `/api/character` is unauthenticated and hands out every player's live session token **[read]**

**`src/adapter/server.ts:951-957`**

```ts
if (path === '/api/character') {
  const id = url.searchParams.get('id') ?? '';
  const c = world.character(id);
  if (!c) return json(res, 404, { error: 'no such character' });
  json(res, 200, { character: { ...c, coin: Math.round(c.coin) }, … });
```

No `resolveCharacter` / `accountForSession` check anywhere in the branch, and `{ ...c }` spreads the
whole `Character` — `mapChar` puts `accountId: r.account_id` and `controllerToken: r.controller_token`
into it. `/api/join` writes the **session token** into that column, and `resolveCharacter` falls back
to `world.characterByToken(token)`.

```
GET  /api/world                          -> every character id (also unauthenticated)
GET  /api/character?id=ch_p0001           -> { controllerToken: "ses_9f3c…", accountId: "acc_…" }
POST /api/act   x-world-token: ses_9f3c…   -> act as that player
GET  /api/me    x-world-token: ses_9f3c…   -> their email address (ADR-0009)
```

Full takeover of any body in the village.

**Smallest fix.** `/api/world` already does it right — replace the spread with an explicit projection
(`id, name, mind, tier, nature, gender, age, office, alive, placeId, coin, standing, needs,
condition, diedTick, deathCause`). `public/index.html` never calls this endpoint, so nothing breaks.
Gating it behind a session as well would be better.

---

## 23. `maybeConceive`'s guard reads the event log, so a woman can carry two children **[read]**

**`src/world/relationships.ts:2308-2315`** guards on `SELECT COUNT(*) FROM events WHERE type = 'Conceived'`.
`Conceived` is only emitted by the consequence path; the paid-company path calls `conceive(...)`
directly and emits only `PaidForCompany`. And `conceive` itself has no `isPregnant` guard —
`birth.ts:141` inserts `preg_${motherId}_${tick}`, a fresh primary key at every tick, so
`INSERT OR IGNORE` deduplicates nothing.

**Scenario.** Sela conceives at tick 100 through `proposition`. At tick 140 she reaches intimacy with
somebody else; no `Conceived` event exists, so a second pregnancy row is inserted. `due()` returns
both and she gives birth twice.

Two more inconsistencies on the same lines: the fertile ceiling is hard-coded `45` (`:2305`) against
`FERTILE_TO = 42` (`birth.ts:48`), and the base chance is a hard-coded `0.16` rather than
`conceptionChance('bonded'|'casual')`.

**Smallest fix.** `if (!couldConceive(db, mother)) return null;` — it already checks `isPregnant` and
the real fertile range.

## 24. Retreat narration names everyone in the room **[read, latent]**

**`src/world/perception.ts:260`**

```ts
const shelter = isUnwitnessed(world.db, place.id);
const present = (shelter ? [] : others).map(…);            // correctly blanked
narration: narrate(world, self, place.id, others.length, heard),   // NOT blanked
events: shelter ? [] : events.filter(…),                   // correctly blanked
```

`narrate` does not receive `shelter` and re-queries the room itself
(`world.charactersAt(placeId)…join(', ')` → `nar.present`), as does `ambient` (`nar.amb.talk` when
`here.length >= 2`). So `observe` returns `present: []` and `events: []`, and then names the other
occupant in prose. The one place in the world where being somewhere is not a public fact reports
exactly who is standing in it.

**Latent only because no retreat can exist** — `retreat.found` is unreachable (see
`docs/audit-unwired.md`). It becomes live the moment the verb is wired.

**Smallest fix.** Pass `shelter` into `narrate` and `ambient` and guard both `charactersAt` re-queries.

---

## 25–37. Smaller, verified

**25. `native.ts:668` — errand `work` skips the exhausted-land and missing-input gates.** The ordinary
work candidate checks `bare` (`native.ts:362`) and the engine refuses `land_spent` / `no_input`; the
"you are standing in it" errand push has neither check *and no damper* (unlike the errand `move` at
:683). A baker short of wood walks to the picked-over Woods and re-proposes the same refused shift
every phase until the pool regenerates — the exact refusal pathology the comment at 353-361 was
written to kill. **[read]** *Fix:* apply the same `bare`/`hasInputs` gate before pushing, and to the
`move` branch at :675.

**26. `native.ts:927` — the wage is priced off the wrong place.** `world.places().find(pl => pl.ownerId === self.id)`
returns the alphabetically-first owned place, not the place being hired for. `hiringHere` is also true
when your beasts stand on ownerless ground (the seeded common), so Hale offers a herdsman's wage
priced on `tradeOf('farm')` = `field` — the wrong curve and the wrong `skillKnownTo` row. Somebody who
owns no place but owns beasts falls through to a hard-coded `'farm'`. This is the same mistake the
comment at 853-855 says was already fixed for `shortOf`. **[read]** *Fix:* `const trade = tradeOf(place.kind);`

**27. `native.ts:1419` — a second, standalone `court` candidate that bypasses the ladder.** It never
consults `nextRung`, so with no prior `Flirted` event `attemptRung` returns `bond.block.skipped`; it
has no damper; and its score includes the `intimacy` **need**, which `driftNeeds` raises monotonically
— so the score *grows* every phase the act fails. Its kin test uses `bondBetween` (one strongest row)
rather than `kinOf`, and includes the string `'child'`, which is not a `BondKind`. **[read]**
*Fix:* delete the block; the ladder candidate already produces `court` correctly.

**28. `native.ts:1828` — the pull to market and the willingness to sell use different reserves.**
The sell candidate reserves `max(isFood ? 7 : 2, worksWith.get(g) * 4)`; the move-to-market pull
reserves only `FOODS.includes(g) ? 7 : 2`. Orin (mill, `worksWith.grain = 3`, reserve 12) holding 10
grain is pulled onto a 3-phase journey to Meridan and then never emits a `sell` when he gets there.
**[read]** *Fix:* use the same expression in both.

**29. `native.ts:894` — `barn` counts only `FOODS`; the engine's in-kind settlement counts every
priced output.** A miller with 0 coin and 200 flour never proposes a hire, though the engine would
have granted it at `inKind = 240`. **[read]** *Fix:* drop the `FOODS.includes(g)` filter and rely on
`REFERENCE_PRICE[g] ?? 0`, exactly as the engine does.

**30. `perception.ts:434` — `available` reads the frozen `RECIPES`/`GATHERABLE` constants.** Everything
else moved to `recipeOf` / `gatherableOf`, which read the authorable content tables. An author who adds
a recipe through `src/content` gets a building natives can work and humans cannot see `work` at.
**[read]** *Fix:* `if (place && recipeOf(world, place.kind)) add('work');` and the same for `gather`.

**31. `perception.ts:582` — `actionCatalogue()` declares `duration: number` and never sets it.**
`/api/grammar` ships `undefined` for every verb, so the browser keeps a hand-written mirror
(`public/index.html:639`) that is missing ten verbs (`tend`, `slaughter`, `requisition`,
`dispose_estate`, `flirt`, `kiss`, `lie_with`, `proposition`, `provide`, `settle_keep`), all priced at
0 phases. **[read]** *Fix:* add `duration: a.duration,` at :586.

**32. `relationships.ts:527` — dead branch.** The only call site of `sawIntimacy` passes `claim: 0`, so
`respect: -0.04 * claim` never executes. That same call also applies the witness's reaction only
toward `a.id` and never `b.id`. **[read]**

**33. `tick.ts:837` — the bailiff's term lapses exactly once, ever.** `if (world.tick !== TERM_END_TICK) return;`
with `TERM_END_TICK = 8`. After tick 8 no term ever ends again. **[run]** — a 30-day run shows
`OfficeVacated tick 8`, `OfficeTaken tick 12`, and nothing after. *Uncertain whether this is intended*
— the header comment reads as a recurring rule ("an office nobody holds is an opening") while the
seed comment reads as a one-off pressure ("an office about to fall vacant"). Worth a decision, not a
blind patch.

**34. `server.ts:195-208` — render-queue ids restart at 0 every boot.** `enqueue` does a plain
`INSERT` with the caller's id, `render_queue` rows are never deleted, and `drain` only flips `status`.
Second start with `ATELIER_BASE_URL` set → `UNIQUE constraint failed: render_queue.id`, thrown *after*
`server.listen()`, so the port binds and then the process dies. Same bug class already fixed twice
elsewhere. **[run — reproduced by direct `enqueue` calls]** *Fix:* add `rq: 'render_queue'` to
`PREFIX_TABLE` and use `world.nextId('rq')`.

**35. `server.ts:455` — `/api/join` does not validate `age`.** `Number(body.age ?? 30)` on `"abc"` is
`NaN`, node:sqlite stores it as NULL, and the `NOT NULL` constraint throws into the generic catch:
the caller gets `500 {"error":"NOT NULL constraint failed: characters.age"}` on a plain bad-input
path. `{"age": 900}` is accepted outright. **[run]** *Fix:*
`const age = Math.max(16, Math.min(70, Math.round(Number(body.age)) || 30));`

**36. `tick.ts:809` — parish relief is handed out in grain.** `distributeParishRelief` withdraws
`'grain'` and `world.addStock(f.characterId, 'grain', f.qty)`; `reliefRoll` sizes the ration as
`ceil(2 - food_days)` sacks on the assumption that one sack is one day. Under `FOOD_DAYS` grain is not
food at all — the relief only works because of §1. It is inert today anyway (`granary_stores` is
always empty: there is no deposit verb), but it must be reconsidered as part of §1/§2, not after.

**37. `db.ts:500` — `ADDED_COLUMNS` is missing `world.epoch_ms` and `world.phase_seconds`,** which are
declared at `db.ts:33-34`. The file's own rule is that a column added to `SCHEMA` and not here "will
exist for you and not for anybody who was already living". **Latent, not live** — every `.sqlite` in
`data/` already has both columns. Separately, `db.ts:514` migrates `last_levy_tick` with `DEFAULT 0`
while `db.ts:32` declares `DEFAULT -999`, so a migrated world silently blocks its first levy for 8
ticks where a fresh one would not.

---

## Checked and clean

So the list above is bounded, here is what I looked for and did **not** find:

- **Determinism.** No `Math.random`, `Date.now` or `new Date` anywhere under `src/world`, `src/core`
  or `src/content`. The only uses are `adapter/server.ts`, `serve.ts` and `agent/llm.ts` — the IO
  edge, where the clock belongs. Six identical 30-day runs on seed 20260827 produced identical output.
- **Erasable syntax.** No `enum`, no `namespace`, no decorators, no TS parameter properties, no
  extensionless relative import, and the one dynamic `import()` in the repo has its `.ts`. All the
  new modules load standalone under `--experimental-strip-types`.
- **`createBond` call sites.** All of `village.ts:492-495`, `engine.ts` ×2, `tick.ts:642/646` and the
  two test files match `(db, id, kind, aId, bId, tick, opts)`. The mother/father pair in
  `bornToday` is correct and a child now gets two parents.
- **Field-name reads.** Every `rel.dims.*` read across `relationships.ts`, `native.ts` and
  `perception.ts` is one of the eight `REL_DIMS`; no `resentment` survives. Every character property
  read in those files is one `mapChar` actually produces — it is `age`, and all three files use `age`.
  `bearChild`'s 28-column INSERT lines up exactly, values and placeholders both.
- **The co-presence gate** now reads `to ?? target ?? who ?? from`, which covers every character
  param name any co-presence verb uses — with the single exception in §16, which has no character
  param at all.
- **`skill.ts`'s calibration checks out.** Every number in the header re-derives from `TRADE_CURVE`
  to the stated decimal: field 2 → 3.12 at 24 shifts → 4.95 at 121; baking 3 → 4.06 → 6.81; smithing
  3 → 3.96 → 6.82; carrying 1 → 1.43 → 1.69.
- **The seed's harvest slots.** `pl_farm_n slots: 8` and `pl_farm_s slots: 6` match `harvestHands(4)`
  and `harvestHands(3)` exactly.
- **`turnTheYear`** is called every phase from `tick.ts` and fires only at `into === 0` and
  `into === half`; sowing and the frost both work, and `landRecovers` correctly excludes fields via
  `hectares = 0`.
- **Argument order and arity** for every other cross-module call I checked — some 60 of them across
  `birth`, `livestock`, `granary`, `skill`, `relationships`, `survival`, `crime`, `estate`,
  `employment`, `content/store`, and every `run`/`one`/`all`/`j` call in `db.ts`, `server.ts`,
  `store.ts`, `validate.ts` and the five big INSERTs.
- **Lazily created tables** (`granary_*`, `field_quality`, `clearings`, `pregnancies`,
  `child_support`, `skills`, `inflows`, `seats`, `retreats`, `purposes`, `livestock`) are all
  `IF NOT EXISTS` behind an `ensure…()` at the top of every public entry point, so an old world file
  does get them.
- **Coin injection through `/api/act`** — `gift`, `give`, `buy`, `sell`, `lend` and `set_price` all
  clamp with `Math.max`, so a negative `qty`/`coin` mints nothing. The unauthenticated *mutation*
  surface is empty; the problem is the unauthenticated *read* in §22.

## Two anomalies I could not reproduce — do not act on these

Both happened once, while three other processes were running against the same tree, and neither
recurred in six subsequent attempts. Recorded only so that if somebody else sees them, they know it
is not the first time.

1. `ReferenceError: Cannot access 'DAYS_PER_YEAR' before initialization` at `seasons.ts:63`
   (`PHASES_PER_YEAR = DAYS_PER_YEAR * PHASES.length`, a top-level const computed across a module
   boundary) on a probe that imported `core/db` → `seed/village` → `world/engine`. I could find no
   cycle from `survival.ts` back to `seasons.ts`, and all 17 modules load standalone.
2. `ERR_SQLITE_ERROR errcode 1555` (a PRIMARY KEY collision) out of `runDays` on a 30-day
   `:memory:` run of seed 20260827. The same script then ran clean seven times.

---

## What to do first

§1 and §2 are one change and must be made together: today's world is standing on a fallback that
contradicts its own design document, and removing the fallback without re-deriving the labour
arithmetic kills the village inside a game year. §3, §4 and §5 are three separate one-line defects
that between them mean **no two people in this world can ever be friends, be betrothed, marry, or —
if they are already married — touch each other.** §6 is why the wage table does not mean what
`wages.ts` says it means. §7 through §12 are the conservation holes `test/economy.test.ts` cannot
see. Everything from §13 down is ordinary work.

```yaml
ATLAS_UPDATE:
  project: Living Village / World
  summary: >
    Read-only correctness audit of the modules written 2026-08-28. 37 findings, ranked.
    Six are load-bearing: raw grain is still a day of food (so the FOOD_DAYS change is inert
    and the bread chain is decorative); the land/labour calibration equates a sack to a
    day-meal, which the bread chain makes false by 2.67x and unaffordable by labour;
    every bond the intimacy ladder forms is created as `lover`, so marriage and friendship
    are unreachable; a spouse counts as kin, so married couples are refused every rung as
    incest; natives propose a verb the grammar does not have; and `setPrice` bands prices
    against the stale seeded reference, halving the constitutional wage anchor.
  completed: docs/audit-today.md
  changed_files: [docs/audit-today.md]
  decisions: []
  created_entities: []
  updated_entities: []
  blockers: >
    Findings 1 and 2 must be fixed as one change - removing the `?? 1` fallback alone
    kills 30 of 34 inhabitants inside a game year (measured).
  tests: >
    node --test test/*.test.ts -> 167 pass, 2 fail (chain.test.ts: "bread is baked" and
    "theft is rare"). Both are downstream of findings 1 and 2.
  risks: >
    engine.ts grew from 4018 to 4123 lines during the audit; line numbers are as of
    2026-08-28 16:16 and should be re-checked before patching.
  next_steps: >
    Re-derive the food/labour calibration; then the three one-line relationship defects
    (engine.ts:1183, relationships.ts:941, native.ts:1300); then the conservation holes.
  sources: [claude, execution]
```
