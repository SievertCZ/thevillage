# chain2 — what the mind cannot fix from inside `native.ts` and `engine.ts`

Written by the worker who owned `src/agent/native.ts`, `src/world/engine.ts` and
`test/chain2.test.ts`. Everything below was measured, not guessed; the probes are
`scripts/chain2-trace.ts` (one person, phase by phase, with the alternatives they
weighed), `scripts/chain2-oven.ts` (why the oven was cold, every phase, sorted
into one cause each), `scripts/chain2-score.ts` (three seeds, one line each) and
`scripts/chain2-larder.ts` (the food arithmetic).

The mill now runs. **Seed 20260827, sixty days: mill 19 → 40 shifts, and 59 → 100
across three seeds.** The bakery lights two to three times as often and on three
times as many separate days, and bread is bought sixty-odd times instead of a
handful. The village still dies, and the three reasons below are not in my files.

---

## 1. Every manufacturing trade in the village loses money on every hired shift

This is the largest remaining fact and it belongs to `src/world/wages.ts`.

At `REFERENCE_PRICE`, per shift:

| works  | inputs                                   | outputs        | margin | `SHIFT_WAGE` |
|--------|------------------------------------------|----------------|--------|--------------|
| farm   | —                                        | 3 grain = 1.80 | +1.80  | 2            |
| mill   | 3 grain = 1.80                           | 2 flour = 2.40 | **+0.60** | 3         |
| bakery | 2 flour + 1 wood + 1 water = 3.60        | 4 bread = 4.00 | **+0.40** | 3         |
| cafe   | 1 grain + 1 water = 0.80                 | 2 ale  = 4.00  | +3.20  | 4            |

A miller pays three coin for a shift that adds sixty *hundredths* of a coin to
his stock. A baker pays three for forty hundredths. A landowner pays two for one
and eighty. **Only the café can afford an employee**, and the café is also the
shortest food chain in the game — one grain and one bucket become two days of
food in a single step, against three grain, a log and a bucket becoming eight
days in two steps.

Observed consequence, seed 20260827: the baker offers **seven** coin a day
(`asking + shortOf * 1.5`, and a cold oven is short of three things at once),
goes from 48 coin to 1 in eleven days, and then cannot buy the flour her oven
needs. The miller goes 140 → 0 over seven days the same way. Both then starve
standing in their own works.

**Request:** either the wage ladder comes down to what a shift actually adds, or
the prices come up so that manufacturing pays for labour. The anchor comment in
`wages.ts` — "a day of the poorest work buys two loaves" — is satisfied by
*gleaning* (you keep the grain), not by *employment* (you are paid coin the
employer never earns). Those two are currently priced as if they were the same
bargain.

I did try capping a master's offer at twice the customary wage inside
`native.ts`. It is economically right and it measured neutral-to-slightly-worse
(bakery 31 → 26 shifts over three seeds), so I did not ship it: coin is not what
kills these two, food is. The cap only matters once there is food to buy.

## 2. The seeded world has seven days of food in it and no way to make more in seven days

`scripts/chain2-larder.ts`, seed 20260827:

```
souls 34   reserve in bodies 170 days   food in bags 64 days
burn 34/day  =>  6.9 days before the village must be feeding itself
sixty days needs 2040 food-days: 255 bakery shifts, or 1020 cafe shifts
bakery capacity: 2 slots x 4 phases x 60 days = 480 shifts; cafe the same
```

Since grain stopped being food the village has **6.9 days of slack**, and inside
those seven days the bread chain has to reach roughly **four bakery shifts a
day** and hold it — which means the mill at four shifts a day, the fields at
twelve, and a carrier at the well and another in the wood, continuously, from the
first morning. Nothing in the seed is arranged for that: the bakery starts with
two flour and three wood, the mill with two grain, and the comment in
`src/seed/village.ts` says so on purpose ("The mill is short of grain, so the
bakery will be short of flour").

That tightness was survivable while everybody could eat wheat out of the sack. It
is not survivable now, and no scoring change in `native.ts` can create the first
week's food.

**Request (seed owner):** either a larger opening larder — a few days of bread
and ale in the village, or a stocked granary the bailiff can share out — or a
staggered start where the fields have already been harvested once. The pressure
Jan wants is preserved either way; what is not survivable is a cold start with
seven days of slack and a two-step chain.

## 3. `granary.ts` / `survival.ts`: an escheated estate can crash the run

Twice during this session a sixty-day run died with:

```
Error: NOT NULL constraint failed: granary_ledger.actor_id
  at intoCommonStore (src/world/granary.ts)
  at bequeath (src/world/survival.ts)
  at die (src/world/survival.ts)
```

and once with `constraint failed (1555)` — a primary-key collision, presumably
two goods escheating to the same `led_${placeId}_${good}_${tick}_in` id in one
phase, or two deaths in the same phase. Both were transient against a tree that
was being edited at the time, so this may already be fixed; recording it because
it kills a whole run rather than one estate. `scripts/chain2-score.ts` now
catches per seed so a crash does not lose the other seeds' numbers.

## 4. Smaller things, noted rather than requested

- **`employment.ts` / `willAcceptOffer`** weighs wage, goodwill and need, and has
  no idea the person being offered two coin a day owns the only bakery in the
  village. I refused it in the `hire` handler instead (`has_a_trade`), because
  that is a fact about the world rather than a preference, but the decision would
  read better beside the rest of the offer logic.
- **The mill has no toll in kind.** `pl_mill` carries `toll: 0.4` and `work`
  gives the whole output to `place.ownerId`, so a baker cannot bring her own
  grain to be ground for a share — the historical arrangement, and the one that
  would free the bakery from needing cash for every batch. That is the single
  structural change most likely to make the bread chain self-sustaining, and it
  touches the `work` handler's ownership model rather than any threshold.
- **Bread's price falls when bread is scarcest.** `set_price` cuts the price when
  a shelf is stale, and a bakery shelf is stale because nobody is *in* the
  bakery, not because the loaf is dear. Seeded at 4.5, it drifts to 1.8 while the
  village starves. The `stale` test wants to know whether anybody *tried* to buy,
  not whether anybody did.
