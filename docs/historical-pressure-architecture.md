# The Historical Pressure Layer — 1414–1514, and what has to be true first

*Status: synthesis (Claude Code, 2026-09-03) over five audits run on the tree at 2026-09-01.
Every number below is measured in one of them; the audits are the evidence and this document
is the map. Recommendations are marked as such — nothing here is decided until it is an ADR.*

Audits: [hist-01 time horizon and scaling](research/2026-09-01/hist-01-time-horizon.md) ·
[hist-02 transmission](research/2026-09-01/hist-02-transmission.md) ·
[hist-03 pressure surfaces](research/2026-09-01/hist-03-pressure-surfaces.md) ·
[hist-04 canonical dataset](research/2026-09-01/hist-04-canonical-dataset.md) ·
[hist-05 generations](research/2026-09-01/hist-05-generations.md).

## 1. The brief

One run is **a century, 1414–1514**, not twenty years. Lipany (1434) is the first large
payoff, not the end. The protagonist is the **village**, not the player; the people of 1514
must not be the people of 1414. The village is **250–400 souls**, because a levy of eighteen
men is the end of a simulation at 34 and a social event at 300. The acceptance test is not
"population stays near 300" but **"population is emergent and capable of long-run
recovery."** (Owner, 2026-09-01.)

## 2. The finding that orders everything else

**There is no village to lay a century on.** On every seed the population goes
34 → 17 → 7 → 3 → 1 → **0 by world-year 25 (AD 1438)**, monotone, without one up-tick.
Not one child has ever been conceived in any run. Nobody has ever died of age. A date
stamped on this simulation today would read *"AD 1438, population 0"* and keep counting
to 1514 at ~380 ms a tick with nobody alive.

So the first steps of the century are **not historical**. They are demographic, and they
are the same steps the social-causality track (ADR-0016, §6a) needs before its own
measurements mean anything — a hundred-day run on a graveyard measures nothing.

## 3. Why nobody is born — three independent, each fatal

| # | Defect | Where | Effect |
|---|---|---|---|
| 1 | `bearChild` writes `attracted_to = '[]'` and nothing ever writes it again | `birth.ts:320` | every village-born child is `bond.block.notDrawn` for life — **a third generation is impossible** |
| 2 | `nextRung` returns `bond.block.top` after `intimacy`; natives reach `lie_with` only through it | `relationships.ts:2485`, `native.ts:1897,1922` | **one conception roll per couple, ever** — ≈ 0.11 children per couple per lifetime against 2.1 for replacement |
| 3 | a ladder-blind `court` candidate re-courts every 2 phases, resetting `sinceTick` against `kiss`'s `minPhasesSince: 4` | `native.ts:2036-2047` | measured **50 `Courted`, 0 `Kissed`** — the ladder is locked at rung one |

Then four that matter as soon as anyone is born: newborn motivation uses two keys that are
not in `Motivation` (`tick.ts:764`), so the next generation has no drives; no `sibling`
bond is written outside the seed, so `kinOf` cannot bar siblings; `endLife` (the
childbirth death) neither bequeaths nor closes bonds; and `Inherited` fires only on the
hunger path.

The owner's instruction (2026-09-03): **fix the birth rate, and make courtship faster.**
Step 1 below is that.

## 4. Why nobody grows old

`ageEveryone` is right — median death 75.4, max 92.5 — and never reached. Hunger (17–19)
and illness (11–15) kill all 34 at a mean age of 42. Two causes:

- **The food chain is one price row short.** `meat` has no `prices` row
  (`seed/village.ts:498-512`), so 1 028 meat = **3 084 day-meals** sat with two farmers
  while 17 of 34 starved. `sell` refused `not_bought`; native cognition prices only goods
  that have a row. **Decided by the owner 2026-09-03: meat has a price**, set to what the
  world needs, not to tuning. The one failing test (`chain.test.ts`, *theft is rare because
  people can eat*) is this defect.
- **The founding cast is a cohort, not a pyramid.** 34 adults aged 23–61, median 42, no
  children, 11 fertile women; the reproductive window closes in world-year 21 even with
  births working. A 1414 start needs an **age pyramid**.

## 5. What a century costs

Measured ms/tick: **2 072 (N=34) · 4 174 (75) · 12 641 (150) · 37 657 (300)** — N^1.6,
18× the cost for 8.8× the people. Live play survives it; an offline century at 300
(~92 h) does not. Ranked culprits:

1. `native.ts:2259,2300` — `livingCharacters()` fully hydrated **twice per character per
   tick** for two village-wide scalars (180 000 row hydrations per tick at N=300). Hoist.
2. `relationships.ts:736` `decayFeelings` — O(N²) sweep **plus** `rungIndex` (`:707`) doing a
   full `events` scan every world day on an append-only table.
3. `shocks.ts:207` — O(N²/P) `ailing` queries (7 500/tick at N=300).

And two floors: **nothing fades or is pruned** (`memories.faded` has no writer; ADR-0005
forbids deletion; every table is monotone for a century), and the engine keeps simulating an
empty world. Locality is the real fix and is a game mechanic, not an optimisation — a
person's world is household, room, workmates, known pairs, fresh gossip and authority,
~15–40 of 300. **P is a constant** (~12–19 places); every locality term is N²/P, so
households-as-places buys ~5× and gives the levy something to bite.

## 6. The calendar seam — small, and honest

There is no parallel clock to build. `yearOf(tick)` already lives in `seasons.ts:89`;
`turnTheYear` (`seasons.ts:457`, called `tick.ts:470`) is already the once-a-year callback.

- `FOUNDING_YEAR_AD = 1414` beside `DAYS_PER_YEAR` in `types.ts:36`
- `yearAD(tick) = FOUNDING_YEAR_AD + floor(tick / PHASES_PER_YEAR)` — verified tick 1 760
  → 1434 (Lipany), tick 8 800 → 1514
- `year` on `WorldTime`, populated at the single site `engine.ts:228`; retire the
  **fifteen** hand-rolled `floor(tick/4)+1` sites
- `chronicle` gets a year; `/api/observe` ships year + season and the client's duplicate
  calendar (`index.html:3446`) is deleted
- **`turnTheYear` is where history arrives.** A pressure dated to a year fires there.

## 7. The invariant history must obey

**No outside event may reach anyone as an objective system message.** `WarNews` already
violates this: `placeId: null, visibility: 'public'` (`warfare.ts:100,157,192`) — a panel
notice with no messenger, no claim, no belief. The correct shape, for every distant
happening: a `truth` row nobody can see, plus beliefs seeded on whoever was there, carried
into the village by a mouth. This is ADR-0016 invariant 3 (claims ≠ beliefs ≠ facts)
applied to the world outside the village, and it is what makes 1415 playable at all: the
engine gets *safe-conduct, arrest, fire*; **who wronged whom is a claim**, held by
different people, sincerely (hist-04 §9).

The transmission machinery needs four small parts before it can carry that far
(hist-02 §7): relax `heardThat`'s `>=` so a second teller corroborates instead of being
refused; lower `WORTH_TELLING` (0.45 exceeds the ~0.33 ceiling on a heard belief, which
is the single reason **no story has ever reached a third person** — 25/25 `told` at
`hops = 1`); widen the two hard-coded kind lists (`socialKnowledge` 8 kinds, `publish` 4)
that make a proposition person-only; and a non-person subject that renders (`gossip`
prints `?` for anything not in `characters`).

## 8. The pressure surfaces that already exist

An authority above the village **exists**: `warfare.ts` (249 lines, wired at `tick.ts:267`)
— war intensity, a manor's quota, a bailiff who drafts the poor and shields his kin,
conscripts who go `away`, news that may be false, homecomings with plunder. It has never
fired: drift is 2 % per game-week. Ranked by visible consequence per unit of push
(hist-03 §7): war intensity (1), `requisition` (2), a single `prices` row (3), treasury and
levy (4), the parish store (5), hail (6), illness (7). Six levers **vanish silently**
today: immigration, combat, weapons, religion, the physical village, export of goods.

**A stranger cannot walk in.** Only `insertChar` (seed), `/api/join` and `bearChild`
(age 0) write `characters`. A mid-run adult insert is picked up instantly by
`livingCharacters`/`decide`/`execute` (probe B1) — the missing part is a `newcomer()` writer
with an age, a purse, an origin and **a stock of beliefs on arrival**, so a traveller is a
carrier and not just a body.

**The village cannot change shape.** 19 places at 1414 and 19 at 1514; `found` works and
no mind proposes it; `bequeath` moves coin and sacks, never property — **6–7 of 9 owned
places are held by the dead** by year 12; `houses` is empty in every run and `'house'` is
forbidden to `found`.

## 9. Memory across generations

Mostly already built, by accident of ADR-0005: `endLife` deletes nothing, a belief passes
from a dying man to a young one at lower credence with the dead man still named as source,
and nothing copies relationship state across a birth or a death — so an inherited grudge
is lawfully a claim re-earned through `learnedIllOf`, not a copied vector. What is missing:
`die()` closes every bond, so ancestry is unqueryable after one generation (no *"his
grandfather"*); no memory is written for a death; and nothing forgets — social belief
confidence never decays, suspicion only accumulates, `markSolved` clears nothing (36 live
suspicions on solved crimes).

The village's own written memory begins only in the 1470s (hist-04): sixty years of canon
is oral, partisan and undated. The `chronicle` table has zero writers and is a panel, not
a document a character can read. Both facts point the same way — **the century's memory is
claims and beliefs, not a register.**

## 10. The 1415 vertical slice

*The news of Hus's death reaches the village.* Tier-A spine: burned 6 July 1415; news in
Bohemia "early August" (tier B, ~4 weeks, no riots recorded); the Stížný list dated
2 September. What travels is not a fact but **several readings of one event**: *he was a
heretic* (the charge sheet) · *he was an honest preacher condemned without proof, a shame
on the whole kingdom* (the nobility, 2 Sept) · *no worthy cause for death could be found in
him* (Poggio, a man on the council's own side). Real, dated, quotable — hist-04 §8.3:
**use these; do not write new ones.**

What the slice needs from the engine: a carrier (§7, §8), a non-person subject and an
event identity several propositions can point at (hist-02 parts 7 and 13), and nothing
else. The village argues about it with the machinery of step 5 of the social slice, which
already exists.

## 11. The player across a century

Four options costed in hist-05 §8, no decision taken. (a) immortal player — breaks
ADR-0016 §4 and the mortality curve; (d) what ships today — silent `not_embodied`, rejoin
as a stranger; (b) **heir succession** — an epitaph instead of a 401, the account continues
as the heir with estate, debts and the family's name (one endpoint plus a `Born`-event
ancestry walk); (c) lineage-as-object — (b) plus the `houses` writes. (b) is a strict subset
of (c). *Recommendation:* (b), after step 1.

## 12. The order — at most ten steps

Steps 1–3 are not historical and are shared with ADR-0016 §6a. Nothing after 3 is worth
building until 1 passes.

1. **A village that lives.** The three birth defects (§3), newborn motivation keys,
   `sibling` bonds, `endLife` → `die`, `bequeath` moves property, a `meat` price row, an age
   pyramid in the seed. *Acceptance (revised by the owner 2026-09-03):* an unattended
   village lives **15-25 years** with births > 0 and deaths of age possible; famine is a
   legitimate ending. Players are the variables that carry it further, and their children
   enter as new characters.
2. **A century that runs.** Hoist `livingCharacters()`; index `rungIndex`; bound locality by
   society; halt or notify on extinction. *Acceptance:* 100 years at N=300 offline in hours,
   not days.
3. **Forgetting.** `memories.faded` writer; social belief decay; four-speed suspicion decay
   with the disproven path turning on the spreader (= §6a step 2).
4. **The calendar seam** (§6). One constant, one function, one field, one payload, one
   deletion.
5. **Carriers, not broadcasts.** `WarNews` through a mouth; `newcomer()` with beliefs on
   arrival; the four transmission parts (§7).
6. **The 1415 slice** (§10) as the first `turnTheYear` pressure. Measure: how many
   inhabitants hold *some* belief about Constance by 1416, with how many readings.
7. **Property and households.** `houses` rows, households as places, `found` proposed by a
   mind with a reason.
8. **Heir succession** for the player (§11 b).
9. **The manor as an actor.** `war_intensity` driven by the dataset's spine (1419–1434),
   `requisition` with a proposer, war tax through the existing levy.
10. **Only then** the thinner half of the century (1440–1514), religion with a proposition to
    disagree about, and the physical village changing shape.

## 13. What we deliberately do not build

Scripted history. A dated event is a *pressure* that enters through a carrier and becomes
claims; it is never a cutscene, never a quest, and never a `truth` row the player reads
directly (ADR-0016). No engine fact about who broke the safe-conduct. No new relationship
dimensions. No planning engine. No `lie` verb until claims are stable.
