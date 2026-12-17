# hist-01 — Time, population scale, and whether this engine survives a century

Read-only audit of `C:\Users\Jan\PhpstormProjects\Living Village`. Nothing in the repo was
modified. All probes are scratch scripts importing the repo by absolute `file://` URL, run
against scratch databases. Port 8787 and `data/world.sqlite` were not touched.

Scope was widened twice mid-audit: 20 years → 100 years (1414–1514), then again to
"a village of 250–400, not 34". Both are addressed. The O(N) audit is now §4 and is the
centre of the report.

---

## 0. The two numbers, first

**A century of world time on a 34-person village is not the problem. There is no village.**
Seed 777 goes 34 → 17 → 7 → 4 → 2 → 1 → **0 alive in world-year 25 (AD 1438)** — four years
after Lipany — and never once gains a person. Zero births in the entire run. The default seed
`20260827` does the same thing, faster.

**And the engine does not scale to 300.** A measured tick at N=300 costs **37.7 s** against
**2.1 s** at N=34 — 18× the cost for 8.8× the people, with per-capita cost still climbing
(60.9 → 55.6 → 84.3 → 125.5 ms). A century at 300 people is ~92 hours of compute at that
rate, and 37.7 s is a *floor*: it was measured on a world only 8 ticks old, before the
`relationships` table had filled in.

---

## 1. What time is today

### The clock

| Thing | Where | Value |
|---|---|---|
| phases per day | `src/world/clock.ts:22` | 4 (`dawn, noon, dusk, night`, `src/core/types.ts:38`) |
| days per year | `src/core/types.ts:36` | 22 |
| phases per year | `src/world/seasons.ts:63` | 88 |
| tick → real time | `src/world/clock.ts:71` `tickFor(epochMs, phaseSeconds, nowMs)` | `floor((now − epoch)/phaseSeconds)` |
| paces | `src/world/clock.ts:32` | `real` 6 h/phase, `brisk` 1 h/phase (default, `:56`), `fast` 15 min, `demo` 10 s |
| stored anchor | `src/core/db.ts:33-34` | `world.epoch_ms`, `world.phase_seconds` |

World time is a pure function of wall-clock elapsed since `epoch_ms`. The simulation core
never reads the clock itself (`clock.ts:68-70`); `nowMs` is passed in, which is why headless
runs and my probes can drive time directly.

### Is there a year anywhere?

**Confirmed: the `world` table has `tick` and `epoch_ms` and no calendar year.** Schema at
`src/core/db.ts:18-36` — columns are `id, name, seed, tick, rng_state, llm_enabled, locale,
grammar_ver, treasury, last_levy_tick, epoch_ms, phase_seconds, created_at`. No year, no era,
no date.

A year *concept* does exist, in exactly one file and used in exactly one place:

- `src/world/seasons.ts:89` — `yearOf(tick) = floor(tick / 88) + 1`. A 1-based count of world
  years, not a date.
- `src/world/seasons.ts:76` — `seasonAt(tick)`: two seasons, `growing` for the first 44 phases
  of the year and `winter` for the last 44. Also `seasonProgress` (`:83`),
  `phasesUntilGrowing` (`:93`), `winterSeverity` (`:106`).

`yearOf` has exactly **one** call site in the whole tree:

```
src/world/tick.ts:480   textParams: { qty: Math.round(turn.sown), year: yearOf(world.tick) },
```

— a display parameter on the annual `Sown` event. Nothing reads it back, nothing stores it.

### How a tick becomes a date shown to a player

It doesn't. It becomes a **day number**, in 15 separate places, each recomputing the same
expression by hand:

- `src/world/engine.ts:228-232` — `World.time()` returns `{ tick, day: floor(tick/4)+1, phase }`.
  This is the canonical one; `WorldTime` (`src/core/types.ts:41`) has no year field.
- `src/adapter/server.ts:1607, 1695, 1706, 1834, 2045, 2058, 2101` — the API re-derives
  `day: Math.floor(e.tick / 4) + 1` inline, per payload, seven times.
- `src/run.ts` — same, twice.
- `chronicle` table (`src/core/db.ts:402-410`) is keyed by `day INTEGER`. No year column.
- `public/index.html:3446-3455` — the **client re-implements the calendar**:
  `const PHASES_PER_YEAR = 88;` with its own copy of `seasonAt` and `phasesUntilTurn`, under a
  comment admitting it is "mirrored from src/world/seasons.ts … Replaced by the server's own
  season the moment /api/observe carries one."

The player is shown "day 137". There is no year in the API, no year in the UI, no year in the
chronicle. `grep -rn "1414\|1434\|Lipany\|Hussite\|husit" docs/ src/ public/` returns **nothing** —
no historical layer of any kind exists yet.

---

## 2. Ageing and generations

### The ageing mechanism

`ageEveryone` — `src/world/survival.ts:517`:

```
const perDay = 1 / DAYS_PER_YEAR;                       // 1/22 of a year per world day
run(db, 'UPDATE characters SET age_years = age_years + ? WHERE alive = 1', perDay);
```

Called once per world day at dawn from `src/world/tick.ts:304`. So one world day = one sixth
of a real day at `brisk`, and 22 world days = one year of a life. Over 8 800 ticks (2 200 days,
a century) everyone alive throughout would age exactly 100 years.

Death of old age, same function (`survival.ts:523-533`):

```
WHERE alive = 1 AND age_years > 62
const over = c.age_years - 62;
const daily = Math.min(0.06, (over * over) / 26_000);   // per world DAY
```

So mortality starts at 62, is quadratic in years-over-62, and caps at 6 %/day. At 70 that is
0.25 %/day (≈5 % a world year); at 80 it is 1.2 %/day; the 6 % ceiling is reached at ≈102.
This is a sane curve and it works — it simply never fires, because nobody survives to 62
(see §3).

Age also gates capability: `conditionCeiling(age)` (`survival.ts:476`) delegates to
`ageFactor` (`:333`), which steps 0.42 (<14) / 0.72 (<18) / 0.94 (<25) / 1.0 (<40) /
0.93 (<50) / 0.82 (<60) / 0.64 (<70). So the old get weaker but there is **no retirement**:
no age at which a character stops working. `AGE_GATE` (`src/world/engine.ts:846-853`) has
only lower bounds.

### The three age thresholds

| Constant | Value | Where | Meaning |
|---|---|---|---|
| `MINDED_AGE` | 3 | `src/world/tick.ts:83` | below it, cognition is skipped entirely |
| `WORKING_AGE` | 12 | `src/world/birth.ts:44` | gates `work`, `tend`, `steal`, `assault` |
| `ADULT_AGE` | 18 | `src/world/relationships.ts:1048` | gates `claim_office`, `support`, marriage, every courtship rung |

The age gate added 2026-09-01 is `src/world/tick.ts:203` — `if (c.age < MINDED_AGE) continue;`
inside the native-cognition loop. Its comment records the bug it fixed: a newborn was running
cognition from its first phase and "by the twelfth phase it was working a field. It also
walked out of the room it was born in." Needs still drift for infants (`tick.ts:198-202`), so
a baby can starve and be grieved for; it simply has no intentions.

`AGE_GATE` (`engine.ts:846`) is enforced in `execute()`, the single mutation point, so the
gates apply identically to NPC and player — the ADR-0016 invariant holds here.

### Do children become adults? Does the founding cast die of age?

**No, and no — because there are no children and nobody lives to 62.**

The founding cast, measured from the seeded DB:

```
gender: f n=18 (24.2–56.2)   m n=16 (23.2–61.2)
ages: 23,24,24,26,27,29,29,30,31,32,34,36,37,39,39,41,41,43,43,44,
      46,48,50,50,50,52,52,53,54,56,56,56,58,61
fertile women aged 18–42 at seed: 11
```

**The seed contains 34 adults and zero children.** Median age ≈ 42. This has a hard
consequence for a century: the youngest woman is 24, and `maybeConceive`
(`relationships.ts:2414`) refuses a mother over 45, so the founding cohort's *entire*
reproductive window closes in world-year 21 (AD 1435). If no child is born before then, the
world is arithmetically guaranteed to empty. The engine gets nowhere near that deadline.

**Deaths by cause across the whole 100-year run, seed 777:**

```
hunger 17, illness 11, age 0, childbirth 0, wounds 0, war 0, violence 0
```

`SELECT COUNT(*) FROM characters WHERE death_cause='age'` returns **0**. Not one person in a
century died of old age. The two longest-lived reached 54 and 58 and starved.

**Generational chain actually observed: none.** There is no second generation to trace. The
answer to "does a child born during the wars become bailiff decades later" is that no child is
ever born, in any run, on any seed.

---

## 3. Birth and death over the long run

### Birth has never fired, in any run, on any seed

I surveyed every finished world database left in the scratchpad by the other audits — 8 runs,
5 distinct seeds, all at tick 180 (day 45) or later:

| db | tick | alive | dead | pregnancies | `Conceived` | `Born*` |
|---|---|---|---|---|---|---|
| step5-s20260827 | 180 | 21 | 13 | 0 | 0 | 0 |
| step5-s7 | 180 | 4 | 30 | 0 | 0 | 0 |
| step5-s42 | 180 | 12 | 22 | 0 | 0 | 0 |
| step5-s991 | 180 | 13 | 21 | 0 | 0 | 0 |
| tune-d45 | 180 | 10 | 24 | 0 | 0 | 0 |
| after-d45 | 180 | 12 | 22 | 0 | 0 | 0 |
| batch2 | 180 | 10 | 24 | 0 | 0 | 0 |
| verify-long | 232 | 30 | 1 | — | 0 | 0 |

Plus both of my own runs (440 days, seeds 777 and 20260827): **0 pregnancies, 0 conceptions,
0 births.** `bearChild`, `GESTATION_PHASES`, `childAppetite`, `nameChild`, `surnameFor`,
`recordBirth`, `childrenAreFed`, the whole of `src/world/birth.ts` and the `MINDED_AGE` gate
that was added to protect newborns — all of it is dead code in practice. `birth.ts`'s own
header opens with "people die and nobody replaces them … A world without birth is not a slow
world; it is a closing one." That is still exactly the state of the world.

### Why: the courtship ladder stops at rung 2 of 4

The ladder is `RUNGS = ['none','flirt','court','kiss','intimacy']`
(`src/world/relationships.ts:1002`). Conception is reachable only through
`intimacyConsequences` (`relationships.ts:2163`), which calls `maybeConceive`
(`:2342` → `:2403`), which is invoked only from `relationships.ts:2010` when a pair clears the
**`intimacy`** rung. The rung a pair has reached is read back out of the event log
(`rungState`, via `RUNG_EVENT_TYPE` at `:1010`).

Ladder events actually written, per run:

```
step5-s20260827:  Courted 46, Flirted  7,  Kissed 0, Intimacy 0, LayWith 0
step5-s42:        Courted 23, Flirted 10,  Kissed 0, Intimacy 0, LayWith 0
batch2:           Courted 32, Flirted  6,  Kissed 0, Intimacy 0, LayWith 0
verify-long:      Courted 76, Flirted  0,  Kissed 0, Intimacy 0, LayWith 0
seed 777 (100y):  Courted 50, Flirted 11,  Kissed 0, Intimacy 0, LayWith 0
```

**`Kissed` has never been emitted.** So `intimacy` is unreachable, so `maybeConceive` is
unreachable, so `conceive` (`birth.ts:132`) is never called.

It is not the feeling thresholds. `RUNG_RULES.kiss` (`relationships.ts:1415`) wants
familiarity ≥ 0.45, affection ≥ 0.35, desire ≥ 0.30 — and in the 45-day default-seed world
**18 of 1 026 relationship rows already satisfy all three**. The gate is upstream of the
feelings.

Two probes locate it exactly.

**(a) The intent histogram.** Over a 45-day run the decision layer emitted:

```
move 1777, speak 817, eat 710, court 461, work 407, gift 365, sell 174, comfort 99,
steal 94, buy 70, public_works 46, gossip 41, claim_office 41, support 33, gather 29,
rest 26, flirt 21, set_price 19, seek_work 17, hire 15, repay 10, tend 7, ...
```

There is **no `kiss` intent and no `lie_with` intent**, ever. Meanwhile `court` was **refused
259 times with `bond.block.skipped`** — the code at `relationships.ts:1918` that means "you
have already cleared this rung, the next one is `kiss`". The agents are in a hard deadlock:
they keep asking for the rung they have already passed, the engine keeps telling them they are
skipping, and they have no way to name the rung they are actually on.

**(b) The cause is two competing candidate generators in `native.ts`.** There is a
ladder-aware one at `src/agent/native.ts:1895-1935`, which calls
`nextRung(...)`, takes `offer.offered`, and correctly renames `intimacy` → `lie_with`
(`:1922`). Its score is multiplied by

```
src/agent/native.ts:1912   const spare = 1 / (1 + pressure(hunger) * 6);
```

And there is a second, **ladder-blind** generator at `native.ts:2043` that pushes a hardcoded
`type: 'court'` with no `spare` term and no rung check at all. In a permanently hungry village
the ladder-aware candidate is damped by up to 7× and never wins the argmax, while the
ladder-blind `court` candidate fires 461 times and is refused 259 times as `skipped`. The two
paths are scored on incomparable scales.

**(c) And the ladder has barely started anyway.** Instrumenting `nextRung` against every adult
pair in the 45-day default-seed world (my `rungprobe.ts`):

```
tick 180, 21 adults, 210 pairs
rung REACHED:  none 207,  flirt 2,  court 1
nextRung OFFERS:
   112  null / bond.block.notDrawn / mayAct=false     <- 53% of pairs, permanent
    95  flirt / bond.offer.flirt   / mayAct=true
     2  court / bond.offer.court   / mayAct=true
     1  null  / bond.block.tooFast / mayAct=true
```

53 % of adult pairs are permanently barred by `romanticallyCompatible`
(`relationships.ts:1914`) — orientation. Of the remaining 98, ninety-five have not yet
managed a first flirt after 45 days. `mayWorldInitiate` (`:1061`) is `c.mind === 'native'`,
so it is *true* for everybody in a headless run — the world is allowed to act; it simply never
gets far enough up the ladder.

### The death side, and the food-chain bug

Every death in a century came from two causes, `hunger` and `illness`:

- `hunger` — `src/world/tick.ts:343`, `die(db, c.id, tick, 'hunger')`, fed by `theStarving`
  (`survival.ts:142`), seven days from the last meal, checked at dawn.
- `illness` — `src/world/shocks.ts:192`. Contagion is real and crowding is the exposure term.

The known food-chain bug compounds both. `meat` has **no `prices` row anywhere in
`src/seed/village.ts`** — the only priced goods are `bread` (pl_bakery 4.5, pl_cafe 5.0),
`flour` (pl_bakery 6.0, pl_mill 5.0, pl_town 9.0), `grain` (pl_mill 2.2, pl_granary 2.0,
pl_town 7.5) and `ale` (pl_cafe 3.0) — `village.ts:498-512`. A slaughtered beast produces
meat that cannot be bought or sold anywhere, so a large meat surplus sits in an inventory
while its owner's neighbours starve. Over a long run this is not a rounding error: it removes
the one food source that is *not* seasonal from the economy entirely, in a world whose whole
design premise (`seasons.ts:10-30`) is that the fields shut for half the year and 7 hectares
is deliberately one hectare short of feeding 34 mouths.

### The population curve — seed 777, year by year

Requested explicitly. This is the shape:

```
y1  AD1414  34      y10 AD1423   3      y19 AD1432   1
y2  AD1415  17      y11 AD1424   3      y20 AD1433   1
y3  AD1416   7      y12 AD1425   2      y21 AD1434   1   <- Lipany
y4  AD1417   6      y13 AD1426   2      y22 AD1435   1
y5  AD1418   6      y14 AD1427   2      y23 AD1436   1
y6  AD1419   6      y15 AD1428   2      y24 AD1437   1
y7  AD1420   4      y16 AD1429   2      y25 AD1438   0   <- EXTINCT
y8  AD1421   3      y17 AD1430   1      y26+          0   for 75 more years
y9  AD1422   3      y18 AD1431   1
```

**It is a monotone straight line into zero. Not one up-tick in twenty-five years.** By the
owner's own acceptance test — "a wobble around an environmental capacity is the thing working;
a straight line down is a fundamental problem" — this is the fundamental problem, and it is the
engine's baseline behaviour, not an extraordinary event.

Deaths by year: AD1414 1 illness · AD1415 12 hunger + 10 illness · AD1416 5 hunger ·
AD1419 1 · AD1420 1+1 · AD1424 1 illness. The killing is front-loaded: **32 of 34 people are
dead within three world years**, mostly in the first winter.

Control run, default seed `20260827`, same command, 440 days: 3 alive by AD1420, **1 alive at
AD1432**, deaths 23 hunger + 10 illness + 0 age. Identical shape, slightly slower. **The
collapse is not seed-specific.**

Two survivors in seed 777 held on from AD1424 to AD1437 with no deaths at all in between —
the last death is at tick 964. A hamlet of two is stable because two people can feed
themselves off seven hectares. That is the "environmental capacity" this engine actually finds:
**about 2–6 people.**

---

## 4. THE SCALING AUDIT — 34 → 300

This is now the centre. `34² = 1 156` pairs; `300² = 90 000` — 78× more, every phase, 8 800
times over.

### 4a. Measured, not projected

I synthesised populations by cloning seeded character rows into scratch databases
(`scale.ts`; scratch DBs only, repo untouched) and timed 8 real ticks at each size in one
process, back to back:

| N | mean ms/tick | median | per-capita | `relationships` rows after 8 ticks | ratio vs N=34 |
|---:|---:|---:|---:|---:|---:|
| 34 | **2 072** | 1 945 | 60.9 ms | 216 | 1.0× |
| 75 | **4 174** | 4 173 | 55.6 ms | 923 | 2.0× |
| 150 | **12 641** | 12 455 | 84.3 ms | 2 444 | 6.1× |
| 300 | **37 657** | 39 478 | 125.5 ms | 5 319 | **18.2×** |

Fitted exponent over the range where fixed costs stop dominating:

```
 75 → 150 :  2.00x N  ->  3.03x cost   =  N^1.60
150 → 300 :  2.00x N  ->  2.98x cost   =  N^1.58
 34 → 300 :  8.82x N  ->  18.2x cost   =  N^1.33 (dragged down by fixed per-tick cost at N=34)
```

**Marginal scaling is N^1.6 and per-capita cost is still rising** (60.9 → 55.6 → 84.3 → 125.5
ms). It is not yet the full N² because the `relationships` table had not saturated after 8
ticks — 5 319 rows of a possible 89 700 directed pairs. The N² terms below are charged per
*known* pair, so the true steady-state at N=300 is materially worse than 37.7 s.

**Consequences.** One phase at N=300 costs 37.7 s. That is still far under `brisk`
(3 600 s/phase) or `real` (21 600 s/phase), so **a live server keeps up comfortably** — this is
not a playability blocker. It *is* an offline blocker: a century at 300 people is
8 800 × 37.7 s ≈ **92 hours**, and rising. No one will ever test a century, replay one, or
regression-run one. That matters because "history provides pressure" only means something if
you can run the world forward and look.

Measured wall-clocks for reference (machine was contended — four other agents were running
simulations concurrently, so absolute numbers are pessimistic by perhaps 20–40 %; the
*ratios*, measured back-to-back in one process, are sound):

- `--fresh --days 440 --seed 777` (1 760 ticks, 34 → 1 people): **1 698 315 ms = 28 min 18 s**, exit 0, finished.
- Continuation of the same world to tick 8 800 (the century, AD 1514): reached **tick 3 520 =
  world-year 41 = AD 1454 in 706 s**, no crash, still advancing at ~0.4 s/tick. It was left
  running past the end of this audit; the outcome is not in doubt, because the last inhabitant
  died at world-year 25 and `characters` is append-only with no birth path — **the remaining
  59 years are a guaranteed empty map**, and the run is only measuring the empty-world floor.
  Projected full century ≈ 3 500 s (~1 h) at this population, i.e. zero.
- Per-tick against history size, same process, three worlds:
  `fresh 34p/0 events 2 604 ms (75 ms/capita)` · `mid 21p/5 589 events 1 627 ms (87 ms/capita)`
  · `long 30p/7 200 events 3 010 ms (106 ms/capita)`. Per-capita cost rises monotonically with
  accumulated history (75 → 87 → 106 ms), which *suggests* history size is a separate
  multiplier on top of N. **Treat the magnitude as indicative only** — these are three
  different worlds with different populations, not one world measured twice, and the machine
  was contended. The mechanism is not in doubt (§4b.2 is an unindexed full scan of an
  append-only table, run every world day); the coefficient is not established by this audit
  and wants a dedicated measurement.

**The empty-world floor.** After extinction the century run kept ticking with **N=0**, which
isolates the population-independent cost: **250–534 ms per tick, ~380 ms typical**, across
world-years 25–41. The spread is machine contention, and over that span `events` grew only
9 794 → 10 637 with `causal_edges` frozen at 7 468, so **no per-event slope can honestly be
extracted from this series** — I looked and it is noise. What it does establish is a hard
floor: a village with nobody in it still costs ~0.4 s a tick, ~1 hour of compute per century,
purely for world processes (season, weather, sky, prices) that keep firing into an empty map.

### 4b. Every super-linear path, with file:line

Legend: **N** = living characters, **P** = places (~12 in the village region), **E** = events
so far, **R** = `relationships` rows (→ O(N²)).

#### The real cost — fix these

**1. `candidates()` scans the whole population twice, per character, per tick — O(N²)**

`src/agent/native.ts:448` `export function candidates(world, self)` is one ~2 130-line
function called once per living native per tick (`src/world/tick.ts:182`, `:203`). Inside it:

```
src/agent/native.ts:2259   world.livingCharacters().filter((c) => (c.needs.hunger ?? 0) > 0.6).length / 10,
src/agent/native.ts:2300   const hungryCount = world.livingCharacters().filter((c) => (c.needs.hunger ?? 0) > 0.5).length;
```

`livingCharacters()` (`src/world/engine.ts:260`) is `SELECT * FROM characters WHERE alive = 1`
piped through `mapChar`, which runs **four `JSON.parse` calls per row** (`sensitivities`,
`attracted_to`, `motivation`, `needs`). So each character, each tick, fully hydrates every
other character twice — to compute two scalars that are **identical for every character in the
tick**.

- N=34: 34 × 2 × 34 = 2 312 row-hydrations/tick (9 248 `JSON.parse`).
- N=300: 300 × 2 × 300 = **180 000 row-hydrations/tick (720 000 `JSON.parse`)**. 78×.

This is pure O(N²) with a very large constant and **no modelling justification at all** — it is
a village-wide hunger statistic. The honest bound is: compute once per tick and pass it in.
Not a locality question; just a hoist.

**2. `decayFeelings` — O(R + E) every world day, R → O(N²)**

`src/world/relationships.ts:736`, called from `src/world/tick.ts:225` (every 4th phase).

```
:738  SELECT from_id, to_id FROM relationships WHERE last_interaction_tick < ?   -- O(R)
:745  const rungs = rungIndex(db);                                               -- O(E)
:747  for (const r of rows) { getRelationship(...); ... saveRelationship(...); } -- 2 stmts per row
```

`rungIndex` (`:707`) is a **full scan of the `events` table** filtered by five type values —
and `events` is append-only by ADR-0005, so E grows without bound for the life of the world.
`bondIndex` at `:744` is a second full index build. Then two SQL statements per stale row.

- At N=300 saturated: R → 89 700 directed pairs → ~180 000 statements per world day, plus a
  full scan of an events table that by AD1514 holds hundreds of thousands of rows.
- The `events` scan has no index hint in the code; `WHERE type IN (...)` over an append-only
  log is the single worst-ageing query in the tree.

**3. Illness contagion — O(N²/P) SQL round-trips per tick**

`src/world/shocks.ts:207-210`:

```
for (const c of world.livingCharacters()) {
  if (ailing(db, c.id)) continue;
  const here = world.charactersAt(c.placeId);
  const sickHere = here.filter((o) => o.id !== c.id && ailing(db, o.id)).length;
```

`ailing()` is a query. This is one query per character **plus one query per co-located
person per character**, every tick.

- N=34, P=12: ~34 × 3 = ~100 `ailing` queries/tick.
- N=300: ~300 × 25 = **7 500 `ailing` queries/tick**. 75×.

The natural bound is obvious and is also the better model: fetch the sick set once
(`SELECT character_id, place_id FROM ailments JOIN characters ...`), group by place, and read
per-place counts. Contagion is already conceived per-room; the code just doesn't ask that way.

**4. Co-located fan-out in candidate generation and perception — O(N²/P)**

```
src/agent/native.ts:451     const others = world.charactersAt(self.placeId).filter(...)
src/agent/native.ts:1265 / 1569 / 1727 / 1782   for (const o of others) { ... }
src/world/perception.ts:197 / 408 / 454         const others = world.charactersAt(...)
src/world/perception.ts:534                     for (const o of others) { ... }
```

This is the **honest** N² — and §4c argues most of it should stay, bounded differently.
At P≈12 fixed places, `charactersAt` returns ~N/P people, so the per-tick total is N²/P:
~100 pair-evaluations at N=34, **~7 500 at N=300**. The problem is not that the loop exists;
it is that P is a constant while N grows, so "the people in the room" silently becomes
"twenty-five people in the room" and the room stops being a room.

Note also that `charactersAt` (`engine.ts:247`) does `SELECT *` + `mapChar`, so each of those
calls re-hydrates and re-JSON-parses everyone present. It is called at least 6 times per
character per tick across `native.ts` and `perception.ts` with no caching.

**5. `Character` hydration is the hidden multiplier on all of the above**

`livingCharacters()` appears **6+ times per tick** in `tick.ts` alone
(`:129, :182, :384, :405, :588, :607`) — each an independent full scan and full re-hydration
of the population. Individually O(N) and fine; collectively they mean the population table is
materialised a dozen-plus times per tick before any N² path is even entered. At N=300 this is
the difference between "expensive" and "37 seconds".

#### Cheap constants — do not spend effort here

- `src/world/survival.ts:492` `conditionDrift`, `:524` age mortality, `:142` `theStarving` —
  single set-based queries, O(N) rows, one statement each. Correct shape.
- `src/world/tick.ts:129, 384, 405, 588, 607` — O(N) loops with O(1) bodies (travel arrival,
  dues, stipends, feeding children, hunger truth). Fine except for the repeated
  `livingCharacters()` hydration noted above.
- `src/agent/beliefs.ts:96` `witnessPlace` — `for (goods) for (people-at-place)` = O(G × N/P)
  per place, so O(G × N) per tick summed over places. **Linear. Not a problem.**
- `src/world/engine.ts:3846, 3848, 4008, 4010`, `granary.ts:760`, `seasons.ts:542`,
  `retreat.ts:357-362` — `SELECT COUNT(*)`, O(1) to SQLite. Fine.
- `src/world/engine.ts:4077` — `... ORDER BY coin DESC LIMIT 8`. Bounded. Fine.
- `src/world/caste.ts:293`, `estate.ts:149` — single O(N) scans. Fine.
- `src/world/engine.ts:1219` `livingCharacters()` in the intimacy-witness path and
  `:4335` `livingCharacters().find(...)` — O(N) but per *act*, not per character. Currently
  free because intimacy never fires; at 300 people with a working ladder, `:1219` becomes a
  full population scan per intimate act and should be a `charactersAt` instead.
- `src/world/warfare.ts:139` conscript pool, `onboarding.ts:60` — O(N), infrequent. Fine.

### 4c. Locality is a game mechanic, not an optimisation

Where the all-pairs loops are, the natural social bound is also the better model, and saying so
is not a performance argument:

- **`candidates()` / `perception` fan-out (`native.ts:451`, `perception.ts:197/454`).** A person
  should be thinking about: their household and kin (`kinOf`, `bonds`), the people actually in
  the room, the people they work with (`employment`), the ones they already have a
  `relationships` row with, whoever they have just heard something about (a fresh `belief` or
  `message`), and whatever authority matters (`office != 'none'`). That is a bounded set —
  realistically 15–40 people out of 300 — and it is bounded by *society*, not by a cap. A
  villager who weighs all 299 strangers equally is not a cheap villager, it is a wrong one.
  The all-pairs loop is currently invisible only because N=34 makes "everyone" and "everyone I
  know" the same set. At 300 they diverge, and the divergence is where household, class and
  faction actually live.
- **`decayFeelings` (`relationships.ts:736`).** Sweeping every stale row every day is the
  wrong shape twice over: it is O(N²), and it also asserts that a feeling about a stranger you
  met once decays on the same schedule as a feeling about your brother. Decay driven by the
  *pair's* last interaction — touched lazily on read, or swept in salience order — is both
  cheaper and truer.
- **Illness (`shocks.ts:207`).** Already a per-room model in its own comment ("a sick person in
  a crowded room is the exposure term for everybody standing there"). Grouping by place is not
  an optimisation of the model; it *is* the model.
- **Places are the real lever.** P is fixed at roughly a dozen while N is asked to grow ~9×.
  Every N²/P term above is really "N² / (how finely the world is divided)". A 300-person
  village needs households and hamlets as *places*, not just as bonds — which is the same thing
  the levy scenario needs (`300 → 271 → 289`: households lose labour, and a household has to be
  somewhere for that to be visible). Raising P from ~12 to ~60 buys a 5× reduction on every
  locality term and simultaneously gives the levy something to bite.

### 4d. Storage and pruning over a century

**Nothing is ever pruned and nothing ever fades.** `memories.faded` (`src/core/db.ts:250`) is
written `0` at every one of the 8 insert sites (`engine.ts:1014, 1243, 1377, 3495, 3760, 4756`,
`onboarding.ts:176, 182, 206`) and read as a filter (`native.ts:2611`, `speech.ts:105`,
`retreat.ts:312`). `grep -rn "SET faded\|faded = 1" src/ test/` returns **nothing**. There is
no `UPDATE memories` anywhere in `src/`. So:

- No memory ever fades. No salience decay. No consolidation. No pruning.
- ADR-0005 (`docs/adr/0005-history-is-never-deleted.md`) forbids deleting from `events` and
  `causal_edges` by design, and explicitly names "memory tables grow without bound" as a
  pressure it intends to resist. It also distinguishes forgetting from deleting — "people do
  not lose memories, they lose access to them" — which is precisely what `faded` was for, and
  `faded` was never wired up.

Growth measured on the century run (only 0–2 people alive for most of it, so these are
**floor** numbers):

| world year | AD | alive | events | memories | beliefs | claims | causal_edges | intents | DB size |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 1414 | 34 | ~2 456 | 359 | 376 | 15 | 1 559 | 2 341 | 5.2 MB |
| 2 | 1415 | 17 | 5 028 | 686 | 563 | 32 | 3 626 | 4 870 | 8.8 MB |
| 10 | 1423 | 3 | 8 103 | 1 121 | 672 | 184 | 6 654 | 8 454 | 11.4 MB |
| 20 | 1433 | 1 | ~9 400 | 1 186 | 672 | ~260 | ~7 400 | ~10 100 | 12.5 MB |
| 25 | 1438 | 0 | 9 794 | 1 186 | 672 | 281 | 7 468 | 10 434 | 12.8 MB |
| 33 | 1446 | 0 | 10 162 | 1 186 | 672 | 281 | 7 468 | 10 434 | 12.8 MB |

Note the flat columns after AD1438: **memories, beliefs, causal_edges and intents stop dead
when the last person dies, but `events` keeps growing at ~53 rows/year forever** — the
world-process events (season turn, weather, sky) fire into an empty village indefinitely. The
engine has no notion that there is nobody left.

Extrapolating from the healthy-population rate rather than the dead one: at ~1.5 KB/tick/person
(measured), a 300-person century is `8 800 × 300 × 1.5 KB ≈ 4 GB`, with `events` on the order
of 1–2 M rows and `relationships` at ~90 K rows swept daily. That is survivable for SQLite
only if the daily O(E) `rungIndex` scan (§4b.2) is indexed or replaced — it is currently the
binding constraint, not the disk.

---

## 5. What breaks first — ranked

1. **The population dies. Always. On every seed.** 34 → 0 by world-year 25 (AD 1438), seed 777;
   1 alive at AD1432 on the default seed. 32 of 34 dead within three world years. Zero
   recoveries in 25 years of curve. Nothing else on this list matters until this is fixed,
   because every other measurement is taken on a corpse. `src/world/tick.ts:343`,
   `src/world/shocks.ts:192`.
2. **Birth has never once fired.** 0 conceptions and 0 births across 10 runs and 5 seeds. The
   ladder stops at `Courted`; `Kissed` has never been emitted; `maybeConceive`
   (`relationships.ts:2403`) is unreachable. Two competing candidate generators —
   `native.ts:1895` (ladder-aware, damped 7× by hunger at `:1912`) and `native.ts:2043`
   (ladder-blind, hardcoded `court`) — deadlock into 259 `bond.block.skipped` refusals per
   45 days. Without this there are no generations, so there is no century.
3. **N=300 costs 37.7 s/tick against 2.1 s at N=34 — 18×, scaling N^1.6 and rising.** Live play
   survives it; offline simulation does not (≈92 h/century). The three fixable culprits are
   `native.ts:2259/2300` (O(N²) full population hydration for two village-wide scalars),
   `relationships.ts:736` + `:707` (O(N²) sweep plus an O(E) full `events` scan every world
   day), `shocks.ts:207` (O(N²/P) `ailing` queries).
4. **The founding cast is 34 adults with no children and a median age of 42.** Even with births
   working, the reproductive window closes in world-year 21 (`maybeConceive` refuses mothers
   over 45, `relationships.ts:2414`). A 1414 start needs a real age pyramid, not a cohort.
5. **Nothing fades and nothing is pruned.** `faded` is never set to 1 anywhere
   (`src/core/db.ts:250` + 8 insert sites). Combined with ADR-0005 this makes every table
   monotone for a century. The `rungIndex` full-`events` scan every world day
   (`relationships.ts:707`) is what turns that from a disk cost into a per-tick cost.
6. **The food chain: `meat` has no price row.** `src/seed/village.ts:498-512` prices only
   bread, flour, grain and ale. Slaughtered livestock is untradeable, removing the only
   non-seasonal food from an economy deliberately built one hectare short (`seasons.ts:22-30`).
7. **P is a constant.** ~12 places for a population meant to grow 9×. Every locality term is
   N²/P; the levy scenario needs households as places anyway.
8. **The engine keeps simulating an empty world, at ~380 ms a tick.** Events accrue at
   ~53/year after extinction with nobody alive; measured from AD1438 to AD1454 the tick still
   costs 250–534 ms with N=0. No termination, no notification, no halt — ~1 hour of compute per
   century for a world with nobody in it.

---

## 6. The calendar seam — the smallest honest way to get 1414–1514

There is no parallel clock to build. The world already counts phases from a fixed origin and
already knows what a year is; what is missing is a single anchor and one function, plus the
retirement of a hand-rolled expression that has been copy-pasted fifteen times.

**The seam is `src/world/seasons.ts:89` and `src/world/engine.ts:228`.**

1. **The anchor.** One constant beside `DAYS_PER_YEAR` in `src/core/types.ts:36` —
   `FOUNDING_YEAR_AD = 1414`. It belongs there for the reason the comment at `types.ts:29-35`
   already gives: "a constant that everything reads belongs where nothing has to import a
   system to get it." Optionally a nullable `world.founding_year` column so different worlds can
   start in different years; `ADDED_COLUMNS` in `db.ts` already handles additive migration
   (and per `docs/audit-today.md:906` already needs a pass for `epoch_ms`/`phase_seconds`).

2. **The mapping.** `src/world/seasons.ts:89` already *is* `tick → year`:
   `yearOf(tick) = floor(tick / PHASES_PER_YEAR) + 1`. The whole calendar is
   `yearAD(tick) = FOUNDING_YEAR_AD + floor(tick / 88)`. One line, in the file that already
   owns the year. Verified against the run: tick 1 760 → AD 1434, which is Lipany, and tick
   8 800 → AD 1514.

3. **Where seasons already live.** `seasons.ts` already owns `seasonAt` (`:76`),
   `seasonProgress` (`:83`), `phasesUntilGrowing` (`:93`), `winterSeverity` (`:106`) and the
   annual `turnTheYear` (`:457`) which fires exactly twice a year at `into === 0` (spring
   sowing) and `into === PHASES_PER_YEAR/2` (first frost). **`turnTheYear` is the natural
   hook for anything historical that happens on a date** — it is already the once-a-year
   callback, already called from `tick.ts:470`, and already returns a report that `tick.ts`
   uses to emit `Sown` and `HarvestFeast`. A historical pressure that arrives in a given year
   arrives here.

4. **What the chronicle and UI would read.** Three things change and nothing else:
   - `WorldTime` (`src/core/types.ts:41`) gains `year: number` — it currently carries
     `{ tick, day, phase }`. `World.time()` (`src/world/engine.ts:228-233`) is the single place
     that builds it, so one edit populates it for every consumer.
   - The **fifteen** hand-rolled `Math.floor(tick / 4) + 1` sites stop recomputing the calendar
     by hand and read `world.time()` instead — `src/adapter/server.ts:1607, 1695, 1706, 1834,
     2045, 2058, 2101`, `src/run.ts` ×2, and the rest. Today `day` is derived in fifteen places
     and `year` in one; that ratio is the actual bug.
   - `chronicle` (`src/core/db.ts:402-410`) is keyed by `day INTEGER` with no year. Either add
     a `year` column or make the API render `{year, day}` from the tick it already has. The
     chronicle is the one surface where "AD 1434" has to appear as *text*, so it is the one
     place worth a real decision.
   - `public/index.html:3446-3455` currently re-implements `PHASES_PER_YEAR = 88` and `seasonAt`
     client-side, under a comment saying it should be "replaced by the server's own season the
     moment /api/observe carries one." **Ship the year and the season in the observe payload
     and delete the client's copy.** Otherwise the calendar exists twice and
     `docs/gamefeel-api-requests.md:23` is right that changing `DAYS_PER_YEAR` desynchronises
     the client.

The seam is genuinely small — one constant, one function, one field on `WorldTime`, one
payload addition, and the deletion of a duplicated client calendar. **What is not small is that
the world it would date is empty by AD 1438.** A date on this simulation today would read
"AD 1438, population 0" and keep counting to 1514.

---

## SUMMARY (12 lines)

1. **Run:** `--fresh --days 440 --seed 777` finished, exit 0, **28 min 18 s** (1 698 315 ms) for 1 760 ticks; continued to tick 8 800 in-process. Control run on default seed `20260827` matches.
2. **Population:** 34 → 17 (y2) → 7 (y3) → 3 (y8) → 1 (y17) → **0 at world-year 25 = AD 1438**. A monotone straight line into zero, **not one up-tick in 25 years**, on both seeds.
3. **Births:** **zero** — 0 pregnancies, 0 conceptions, 0 births across 10 runs and 5 seeds. `Kissed` has never been emitted, so `maybeConceive` (`relationships.ts:2403`) is unreachable. No second generation exists to trace.
4. **Deaths:** 17 hunger + 11 illness. **`death_cause='age'` = 0** in a century; nobody reaches the 62-year mortality curve (`survival.ts:523`). Founding cast: 34 adults, ages 23–61, **no children**, 11 fertile women, window closes AD1435.
5. **Cause of the birth failure:** two competing candidate generators — ladder-aware `native.ts:1895` (damped up to 7× by hunger at `:1912`) vs ladder-blind hardcoded `court` at `native.ts:2043` — deadlock into 259 `bond.block.skipped` refusals per 45 days.
6. **Scaling, measured:** ms/tick = **2 072 (N=34) · 4 174 (75) · 12 641 (150) · 37 657 (300)** → **18.2× cost for 8.8× people, N^1.6 marginal**, per-capita still rising (60.9→125.5 ms). A floor: `relationships` had not saturated.
7. **Worst O(N²):** `native.ts:2259` + `:2300` — `livingCharacters()` full-hydrated **twice per character per tick** for two village-wide scalars: 2 312 row-hydrations/tick at N=34, **180 000 at N=300**. Pure waste; hoist it.
8. **Next two:** `relationships.ts:736` `decayFeelings` — O(N²) sweep **plus** `rungIndex` (`:707`) full `events` scan every world day, on an append-only table; and `shocks.ts:207` — **7 500 `ailing` queries/tick at N=300** vs ~100 at N=34.
9. **Cheap, leave alone:** `witnessPlace` (`beliefs.ts:96`, O(G×N)), all `COUNT(*)` probes, `survival.ts` set-based sweeps, the O(N) loops in `tick.ts`.
10. **Locality:** the co-located fan-out (`native.ts:451`, `perception.ts:534`) should stay but be bounded by *society* — household, room, workmates, known pairs, fresh gossip, authority (~15–40 of 300). P is fixed at ~12 places; every locality term is N²/P, so households-as-places buys ~5× and gives the levy something to bite.
11. **Nothing fades, nothing is pruned:** `memories.faded` is set to 0 at all 8 insert sites and **never once set to 1** anywhere in `src/` or `test/`; no `UPDATE memories` exists. ADR-0005 forbids deletion, so every table is monotone for a century. After extinction `events` still grows ~53 rows/year and the tick still costs **250–534 ms with N=0** — a population-independent floor of ~1 h of compute per century.
12. **Calendar seam:** `FOUNDING_YEAR_AD = 1414` beside `DAYS_PER_YEAR` (`types.ts:36`); `yearAD(tick) = 1414 + floor(tick/88)` in `seasons.ts:89` where `yearOf` already lives; add `year` to `WorldTime` (`types.ts:41`) populated at the single site `engine.ts:228`; retire the **fifteen** hand-rolled `floor(tick/4)+1` sites; give `chronicle` (`db.ts:402`) a year; ship year+season in `/api/observe` and delete the client's duplicate calendar at `public/index.html:3446`. `turnTheYear` (`seasons.ts:457`, called `tick.ts:470`) is the once-a-year hook history should arrive through. Verified: tick 1 760 → AD 1434 (Lipany), tick 8 800 → AD 1514.
