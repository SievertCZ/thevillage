# What the chain needs from files it does not own

**Actor:** Claude Code (`actor_type: claude`) · **Source:** claude · **Project:** Living Village / World
**Scope of the work:** `src/agent/native.ts`, `src/world/engine.ts` (the `work`, `hire`,
`seek_work`, `pay_wages`, `sell`, `buy`, `set_price`, `gather`, `eat`, `steal`, `tend`,
`slaughter` handlers, `RECIPES` resolution), `src/world/grammar.ts` (two entries),
`test/chain.test.ts` (new), `scripts/chain-probe.ts`, `scripts/trace.ts`,
`scripts/baker-probe.ts`, `scripts/bread-probe.ts`, `scripts/larder-probe.ts`, this file.

Everything below is a request against somebody else's file, in the order it matters.

---

## 0. `src/world/survival.ts` — THE FOOD IS IN THE CORPSES

This is the largest single defect I found and it is not in my files. Read it
first; every long-run number in the project is standing on it.

`bequeath()` moves coin and goods to an heir. With **no** heir it sends the coin
to the common purse — correct, and the constitution says so — and then simply
**leaves the goods in the dead man's inventory for ever**. Nothing ever reads
them again. They are not in the world and they are not out of it; they are in a
corpse.

Measured, seed 20260827, 120 days, after all of my work:

```
grain + bread + meat + flour lying in the village          776
   Hale Dorn   (dead)                                      321
   Dren Coll   (dead)                                      191
   Bela Ruskin (dead)                                      184
   ------------------------------------------------------------
   held by the dead                                        696   (90%)
   held by the eight living                                 80

27 of 34 dead, 19 of them inside a winter
```

Every probe in this repository that reports "grain in the village" — mine
included, and §0.3 of `docs/seasons-api-requests.md` — has been counting the
contents of graves. The village does not starve beside its own grain quite as
much as we thought; it starves because a third of the harvest is buried with the
first landowner to die, and then his neighbour's is buried with him, and the
world runs down.

It compounds: an heirless death is likeliest exactly when the village is dying,
so the food leaves the world fastest at the moment it is needed most.

The fix is one branch, and the constitution already says what belongs in it —
an estate with no heir goes to the parish:

```ts
} else {
  if (coin > 0) run(db, 'UPDATE world SET treasury = treasury + ? WHERE id = 1', coin);
  // And the goods. A man with no heir does not take three hundred sacks of
  // grain into the ground with him. They are the parish's now - `deposit` them
  // into the common store in granary.ts, or scatter them to the place he died
  // in, but they must not stay where nothing can ever reach them again.
  for (const g of goods) { ... }
}
```

`granary.ts` has `owner_id = 'parish'` for exactly this, and `distributeParishRelief`
already knows how to give it out. Whoever owns `survival.ts` should decide
whether it is the parish store or the floor of the room he died in; either is a
world, and the present behaviour is not.

## 1. `src/seed/village.ts` — one line, and it retires a fallback

The content model is adopted in `engine.ts`: `recipeOf(world, kind)` and
`gatherableOf(world, kind)` read the content tables, and `native.ts` goes through
them too. But the tables are filled by `seedContentFromConstants`, which lives in
the seed — so until that line exists, a fresh world has empty content tables and
**every recipe in the world would be `undefined`**, which is a village where
nobody can work at all.

So the resolver falls back to the constant:

```ts
export function recipeOf(world: World, kind: string) {
  return recipeFor(world.db, kind) ?? RECIPES[kind];
}
```

Please add, next to `seedPurposes(db)`:

```ts
import { seedContentFromConstants } from '../content/from-constants.ts';
...
  seedPurposes(db);
  seedContentFromConstants(db);
```

Then the `??` in `recipeOf` / `gatherableOf` should go, and a kind with no row
should come back `undefined` and mean it. Until then the fallback is load-bearing
and must not be removed.

## 2. `src/world/survival.ts` — meat is worth three days, not one

`FOOD_VALUE` has no `meat`, so `ate()` falls through to `?? 1` and a portion of
beef restores one day of reserve. `wages.ts` `FOOD_DAYS` says `meat: 3`, and
`livestock.ts` builds its whole balance on `MEAT_DAYS = 3` — 50 portions × 3 =
150 day-meals, 20% of what the village eats in a year. At one day it is 6.7%,
and the arithmetic in the livestock header is wrong by a factor of three.

```ts
export const FOOD_VALUE: Record<string, number> = {
  bread: 3,
  meat: 3,      // <- 
  grain: 1.5,
  flour: 1.5,
  ale: 0.5,
};
```

`eat` in `engine.ts` already offers meat in its order, and `native.ts` counts it
as food and as larder. This is the only line left.

## 3. `src/i18n/index.ts` — six keys with no strings

Emitted by handlers that now exist. They render as bare keys today.

| Key | English | Params |
|---|---|---|
| `ev.tended` | {actor} waters the {head} head at {place}. | actor, head, place, coin |
| `ev.slaughtered` | {actor} slaughters a beast: {portions} portions of meat. | actor, portions |
| `ev.wagesInKind` | {actor} has no coin for {target} and pays him out of the heap — {coin} worth. | actor, target, coin |
| `act.tend` | Water and feed the herd. | — |
| `act.slaughter` | Kill a beast for meat. | — |
| `good.meat` / `good.livestock` | meat / a beast | — |

Czech to match. `livestock.failing` / `.hungryNow` / `.stillGrowing` /
`.keepForWinter` / `.ready` are returned by `slaughterCase` and are not rendered
anywhere yet, but will be as soon as perception shows the argument.

## 4. `src/world/purposes.ts` — the smithy disagrees with the recipe, and I picked one

`purposes.ts` says `ore → iron → tools/knife`. `RECIPES.smithy` says
`ore 2 + wood 1 → tools 1`. **I have kept the recipe**, because it is what the
engine actually runs and because the file's own comment — *"Short chains on
purpose: pressure comes from single points of failure"* — argues for it. Please
align `purposes.ts` to `ore → tools`, or say why not.

That leaves the real hole, which is not mine to close: **`iron`, `knife` and
`armour` have no production path anywhere**, and `resolveFight()` in
`survival.ts` reads `knife` and `armour` as combat modifiers. There is a weapon
system with no way to obtain a weapon. Either give the smithy a second recipe, or
stock them at Meridan Market and let them be bought — the seed already prices
`iron` and `tools` there and prices neither knife nor armour.

Related and larger: **`mine`, `smithy`, `tavern` and `manor` have recipes and no
instance in the village**, so four of the ten production recipes are unreachable.
`ore` therefore has no consumer and `tools` no maker, which is why `improve`
almost never fires — its cost includes tools.

## 5. `src/world/tick.ts` — public works still burn coin

Flagged in the daily log of 2026-08-27 as P0 and still true. Over 120 days on
seeds 7 and 991 the money in living purses fell to **44 and 82 coin** across the
whole village. Part of that is deaths (an heirless estate goes to the treasury),
but the treasury only ever empties through `public_works`, which raises a
building level and destroys the coin. A market with no money in it cannot move
food, and food that cannot move is people starving beside full barns.

`finishCommission` already pays named holders for materials, which is the right
shape. The wage half now works too — see §7 — so the remaining leak is whatever
the commission does not spend.

## 6. `src/world/relationships.ts` and the speak candidate — the largest single sink

Not a defect I can price, but the biggest number in every run I measured:

```
44 days, seed 20260827, 24-28 alive
   speak    2555 decisions        <- 55% of every phase in the village
   move      953
   work      740
   eat       745
```

`speak` is proposed once per person present, so in a room of eight it gets eight
throws of the dice against one for working — the same max-of-many bias that made
`move` 1,399 before I damped it. I damped `move` in my own file and left `speak`
alone deliberately, because the bond ladder and the novelty floor are somebody
else's calibration and a change here would move both. Worth somebody's attention:
**the village currently spends more than half its waking life in conversation**,
and every phase of it is a phase not spent on the chain.

## 7. Things I changed in `engine.ts` that touch your assumptions

Stated so nobody is surprised.

- **`work`: the recipe test used to stand above the commission block**, so parish
  work was refused at any building that manufactures nothing — a chapel, a
  square, a granary. 423 refusals in 44 days, all of them `No work at The
  Chapel`, while the parish held a fund to pay those men. Moved below.
- **`work`: a wage may be settled in kind** out of what the shift produced, at
  `REFERENCE_PRICE`, when the master's purse cannot cover it. Emits
  `WagesPaid` with `payload.inKind`. No coin is created; `test/chain.test.ts`
  proves the money supply is unchanged by it.
- **`hire`: a master may hire on his barn as well as his purse**, since `work`
  can settle in kind. And **a herd on common ground is a works**: you may hire
  for beasts you own standing on a pasture nobody owns.
- **`steal` at a granary reads `granary_stores`**, not the keeper's pockets.
- **`gather` draws on the standing crop** through `takeFromLand`, exactly as
  `work` does. A place with `yield_cap = 0` is unbounded as before, so flowers
  and books are unchanged; the Woods now has one pool rather than two.
- **`eat` offers meat**, between bread and grain.
- **`seek_work` no longer pays a flat 3**: the wage is `customaryWage(kind) +
  shortOf * 1.5`, capped at a third of the asker's purse, and **a master whose
  works cannot run will take on a stranger** — need opens a door that
  acquaintance keeps shut.
- `grammar.ts` gained `tend` and `slaughter` (group `physical`; the spec said
  `group: 'work'`, which is not one of the five).
- `native.ts` exports `driverTally`, a Map counting `type:driver` of every
  decision. It is an instrument for the probes in `scripts/`; nothing in the
  world reads it and clearing it changes nothing.

## 8. Still open, and honestly stated

- **Two men still hold most of the grain** while they are alive, and all of it
  once they are dead (§0). Wages in kind and charity out of a real heap are two
  channels and they help; **rent is still not built** and the constitution lists
  it. `leverageOver` in `granary.ts` gives it a number.
- **120 days is still attrition.** At 44 days (two game-years) the village holds
  at 24-28 of 34. At 120 days (five and a half winters) it is 7-13. Some of that
  is §0 and some of it is distribution, and I cannot tell which until §0 is
  fixed, because the measurement instrument is counting graves.
- **The herd dies in most runs.** Once the harvest was worth what it is worth,
  the two men who own the beasts spend the growing season in their fields, which
  is correct, and the beasts go unwatered. The answer is that they should hire a
  herdsman, and `hire` requires the master to be standing at the pasture. Either
  hiring has to reach across the village, or a beast has to be somewhere its
  owner already is.
- **Nobody sells wood, stone or water.** The Woods, the Quarry and the Well have
  no owner, so no counter. Every one of them is now reachable by errand, which is
  why the chain runs at all — but there is no trade in any of them, and a trade
  is what would let somebody make a living carrying water rather than doing it
  as an errand for a master.
