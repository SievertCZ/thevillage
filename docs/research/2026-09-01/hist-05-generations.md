# hist-05 — Can a village outlive its founders?

**Slice:** the generational chain (birth → adulthood → pairing → reproduction → ageing → death →
inheritance → what is remembered). **Read-only audit**; nothing in the repo was modified.
**Tree as at 2026-09-01**, after that day's fixes. **Actor:** Claude Code (`actor_type: claude`).

Target world: **1414–1514, one hundred game years, 250–400 people.** At 22 game days to the year
(`DAYS_PER_YEAR = 22`, `src/core/types.ts:36`) that is **2,200 world days / 8,800 phases**.

---

## 0. The answer in one paragraph

**Today the village cannot outlive its founders, and it is not close.** In the commissioned run
(`--fresh --days 1100 --seed 777`) **not one child was born and the village went extinct on day 527
— game year 23.9 of a planned 100**, with all 34 founders dead: 19 of hunger, 15 of illness, **0 of
old age**. The failure is not demographic bad luck — it is three
specific, provable defects on the reproductive path, each of which alone is sufficient to make the
century impossible:

1. `nextRung` refuses to offer `intimacy` to a couple who have already had it once
   (`bond.block.top`, `src/world/relationships.ts:2485`). A monogamous couple therefore gets
   **exactly one conception roll in their entire lives**, at p ≈ 0.11–0.16.
2. The `court` candidate in `src/agent/native.ts:2036-2047` is **ladder-blind** — it proposes
   `court` without consulting `nextRung`, so a courting pair re-courts every 2 phases, which
   perpetually resets `rungState.sinceTick` and holds `kiss` (`minPhasesSince: 4`,
   `relationships.ts:1417`) in `bond.block.tooFast`. Measured: **50 `Courted`, 0 `Kissed`.**
3. `bearChild` writes `attracted_to = '[]'` (`src/world/birth.ts:320`) and nothing ever writes it
   again. Every village-born child is permanently `bond.block.notDrawn` and can never climb the
   first rung. **The third generation is structurally impossible**, independent of everything else.

Old age, by contrast, works properly and is the one part of the century that is already built:
median death at **75.4**, nobody past **93**. The founding cast *would* clear out on schedule — if
hunger and illness did not kill everyone at a mean age of 40 first.

---

## 1. The generational chain, end to end

### 1.1 Birth — the machinery exists and is good

| Piece | Where | Verdict |
|---|---|---|
| `pregnancies` table, gestation = 66 phases (¾ year) | `src/world/birth.ts:41,61` | works |
| `conceive` / `due` / `recordBirth` | `birth.ts:132,164,177` | works |
| `birthOutcome` (hard birth, stillbirth, mother lost) | `birth.ts:194` | works |
| `bearChild` — a real inhabitant from day one | `birth.ts:295` | works, with three defects below |
| `bornToday` sweep, parent bonds, `Born` event | `src/world/tick.ts:~740-835` | works |
| `child_support`, settlement vs maintenance | `birth.ts:398-540` | works, never exercised |
| `childrenAreFed` → `keptBy` | `tick.ts:585`, `birth.ts:669` | works |

Ages: `MINDED_AGE = 3` (`tick.ts:83`, gates `decide()` at `tick.ts:203`), `WORKING_AGE = 12`
(`birth.ts:44`), `ADULT_AGE = 18` (`relationships.ts:1048`). The 2026-09-01 age gate is
`AGE_GATE` in `src/world/engine.ts:846` — `work`, `tend`, `steal`, `assault` at 12;
`claim_office`, `support` at 18 — enforced in `execute` at `engine.ts:879-882`. The romance ladder
is gated separately, inside `attemptRung` (`relationships.ts:1911`) and `nextRung`
(`relationships.ts:2474`), both by `isAdult`. That is coherent and I found no hole in it.

**Three defects in `bearChild` (`birth.ts:316-330`), all in one INSERT:**

- **`attracted_to = '[]'`.** Nothing anywhere writes this column after creation — the only three
  writers are the seed (`src/seed/village.ts:444`), `/api/join` (`src/adapter/server.ts:890`) and
  this line; there is no `UPDATE ... attracted_to` in `src/`. Proven below.
- **`motivation = {BELONGING: 0.4, SECURITY: 0.35, KIN: 0.25}`** (`tick.ts:764`). `BELONGING` and
  `SECURITY` are **not `Motivation` values** — the enum is `SURVIVAL, WEALTH, POWER, KIN, STATUS,
  FAITH, VENGEANCE, LEGACY, INTIMACY` (`src/core/types.ts:176-188`). Two of a child's three drives
  are dead keys. A person born in this world grows up with `KIN` and nothing else; `INTIMACY`,
  `LEGACY` and `WEALTH` are literally zero for life, because nothing ever re-seeds them.
- **No `sibling` bond.** `createBond(..., 'sibling', ...)` appears exactly once in the whole tree,
  in the seed (`src/seed/village.ts:527`). Two children of the same mother are never made siblings,
  so `kinOf` (`relationships.ts:962`, which reads only `parent`/`sibling`) does not contain them
  and **`bond.block.kin` never fires between full siblings.** Over a century in a closed village
  this is not a curiosity.

### 1.2 The ladder — proven shut, and proven shut *for a reason*

`RUNGS = ['none','flirt','court','kiss','intimacy']` (`relationships.ts:1002`), `RUNG_RULES` at
`relationships.ts:1389`. Conception hangs off the fourth rung: `intimacyConsequences` →
`maybeConceive` (`relationships.ts:2342`, `:2403`) → engine `case 'conception'`
(`src/world/engine.ts:1427`) → `conceive`.

**Measured over the whole run (seed 777, `--fresh --days 1100`, extinction at year 23.9):**

```
Flirted 11   Courted 50   Kissed 0   Intimacy 0   LayWith 0   Conceived 0   Born 0
```

The `Courted` events are almost all one pair, and the event log shows the mechanism directly:

```
tick  42 Flirted  ch_maya|ch_pell
tick  49 Courted  ch_maya|ch_pell   gap 7
tick  51 Courted  ch_maya|ch_pell   gap 2
tick  53 Courted  ch_maya|ch_pell   gap 2
   ... 25 more, gap 2 every time, to tick 107
tick 109 RungRefused ...
```

`RUNG_RULES.kiss.minPhasesSince = 4` (`relationships.ts:1417`) is measured from
`rungState.sinceTick`, which `foldRungs` (`relationships.ts:1290-1300`) resets on **every**
`Courted` event, including a repeat at the same rung. The gap is 2. **The courtship is locked at
`court` by its own repetition.** The culprit is the second, ladder-blind `court` candidate at
`src/agent/native.ts:2036-2047`, which never consults `nextRung` — unlike the disciplined generator
a hundred lines above it (`native.ts:1897-1937`) which does.

**Probe (`scratchpad/drive4.ts`), disciplined ladder, both sides fed desire.** Two seeded adults,
kept fed and co-located, driven strictly by `nextRung`, with mutual gifts and comfort:

```
rung successes: {flirt:1, court:1, kiss:1, lie_with:1}
first tick each: {flirt:1, court:3, kiss:7, lie_with:11}
reached: intimacy
final nextRung: {"offered":null,"considered":null,"reasonKey":"bond.block.top"}
```

So **the ladder is not intrinsically shut** — a pair can reach intimacy in eleven phases. Two things
shut it in practice:

- **Desire is fed one-sidedly.** `RUNG_RULES.kiss` needs `desire ≥ 0.3` on **both** sides
  (`relationships.ts:1416-1424`). In `scratchpad/drive2.ts` — the same probe with gifts flowing only
  one way — after 600 phases the pair sat at `court` with `A→B desire 0.187` against
  `B→A desire 1.0`, every other dimension pinned at 1.0 and attraction 0.97 both ways. The stimuli
  that raise `desire` are being courted, being given flowers, and clearing a rung. Once a pair is
  stuck at `court`, `nextRung` stops offering `court`, so the one channel that fed desire mutually
  closes behind them.
- **`bond.block.top`.** `nextRung`, `relationships.ts:2485`: `if (idx >= RUNGS.length) return
  {offered: null, ..., reasonKey: 'bond.block.top'}`. `rungState` keys on an **unordered** pair
  (`pairId`, `relationships.ts:1271`, used at `:1314`), so this is symmetric and permanent. Natives
  only ever propose `lie_with` through `offer.offered` (`native.ts:1897, 1922`). **The world offers
  a given couple one act of intimacy and never offers it again.**

### 1.3 Can a second generation happen at all? Yes — barely. A third? No.

`scratchpad/gen-chain.ts` drives the whole chain through the real engine:

```
STAGE1 reached intimacy | nextRung now: bond.block.top
STAGE2 conceived after repeat intimacy: true   (2 Intimacy events, 1 Conceived)
STAGE3 born: Vurn Ordo  id=ch_elara_106  age_years=0
        attracted_to=[]  motivation={"BELONGING":0.4,"SECURITY":0.35,"KIN":0.25}
        standing=0.5  coin=0
        bonds: parent(ch_elara→child), parent(ch_pell→child)
        relationships: 0   beliefs: 0   memories: 0
STAGE4 gen-3: child.attractedTo = []  romanticallyCompatible = false
        nextRung = bond.block.notDrawn ; attemptRung(flirt) -> blocked bond.block.notDrawn
```

And the counterfactual isolating the single line (`scratchpad/probe-gen3b.ts`):

```
A) as born  : attractedTo=[]      compatible=false  attemptRung=bond.block.notDrawn
B) with pref: attractedTo=["m"]   compatible=true   attemptRung=bond.block.notEarned
```

`romanticallyCompatible` (`relationships.ts:875-876`) requires **both** sides to name the other's
gender. A newborn names nobody, for ever. Setting that one column moves the refusal from a wall
(`notDrawn`) to an ordinary earned-feelings gate (`notEarned`). **This is a one-line blocker on the
entire third generation**, and it is the cheapest fix in this report.

Note that generation 2 required *driving `lie_with` directly*, past `bond.block.top`. Under the
world's own offers that couple would have had one 12–16 % roll and then nothing for the rest of
their lives.

---

## 2. The replacement arithmetic at 300 people — the headline number

The world's own age-mortality curve, measured in isolation (`scratchpad/lifespan.ts`: 4,000 people
started at 20, aged 90 game years, nothing but `ageEveryone` allowed to kill):

```
died of age: 4000 (100 %)   age at death: min 62.9  p10 69.3  median 75.4  p90 81.9  max 92.5
P(a 20-year-old reaches 62) = 100.0 %   70 = 87.1 %   75 = 53.2 %
                              80 =  19.0 %   85 =  2.7 %   90 =  0.1 %
```

Life expectancy under the world's own ageing model is therefore ≈ **75 years**.

**What a stationary village of 300 needs.**

| Quantity | Arithmetic | Value |
|---|---|---|
| Deaths per year | 300 ÷ 75 | **4.0** |
| Live births per year needed | = deaths | **4.0** |
| Adults (18+) in such a pyramid | 300 × (75−18)/75 | ≈ 228 |
| **Conceptions per 100 adults per year** | 4.0 ÷ 0.94 ÷ 2.28 | **≈ 1.9** |
| Fertile women (18–42, half the pyramid) | 150 × 24/75 | ≈ 48 |
| Acts of intimacy per fertile woman per year | 0.083 ÷ (0.94 × 0.12) | **≈ 0.7** |
| Surviving children per couple per lifetime | replacement | **≈ 2.1** |

**What the ladder delivers.**

- *Structural ceiling.* One world-offered act of intimacy per couple, ever, at
  `p = 0.16 × youth × health × fed` (`relationships.ts:2429`; ≈ 0.118 for a healthy 25-year-old at
  condition 0.6), times ≈ 0.94 that the birth goes well (`birthOutcome`, `birth.ts:194`) =
  **≈ 0.11 children per couple per lifetime.** Against a replacement need of 2.1 that is
  **short by a factor of ~19.** A monogamous village cannot replace itself at *any* population size.
- *Measured.* In the 1,100-day run: **0 conceptions in ~117 adult-years** — 0.0 per 100 adults per
  year against the 1.9 required. The ladder never reached the rung above `court`.

The second path to conception — `proposition` at a brothel, `engine.ts:4260`,
`conceptionChance('paid') = 0.05` (`birth.ts:~385`) — *is* repeatable and ladder-free. It fired
zero times in the measured run.

**No population size fixes this.** Three hundred people with a per-couple lifetime fertility of 0.11
decay exactly as fast as thirty-four do. Scale changes what a levy of eighteen men means; it does
not change a birth rate of zero.

---

## 3. The age pyramid over time (seed 777)

Reconstructed from `characters.age_years`, `died_tick` and the `Born` event log
(`scratchpad/pyramid.mjs`):

```
year | pop | fertile F 18-42 | M 18-45 | <18 | 18-45 | 46-61 | 62+ | mean age
   0 |  34 |  12 |  9 | 0 | 23 | 11 | 0 | 38.4
   1 |  33 |  11 |  9 | 0 | 21 | 11 | 1 | 39.2
   2 |  11 |   4 |  3 | 0 |  8 |  2 | 1 | 38.8
   3 |   6 |   1 |  2 | 0 |  4 |  2 | 0 | 37.0
   6 |   5 |   1 |  1 | 0 |  3 |  2 | 0 | 40.6
   9 |   3 |   0 |  1 | 0 |  1 |  2 | 0 | 43.3
  12 |   2 |   0 |  0 | 0 |  0 |  2 | 0 | 53.0
  16 |   2 |   0 |  0 | 0 |  0 |  2 | 0 | 57.0
  17 |   1 |   0 |  0 | 0 |  0 |  1 | 0 | 56.0
  23 |   1 |   0 |  0 | 0 |  0 |  0 | 1 | 62.0
  24 |   0 |   — |  — | — |  — |  — | — |  EXTINCT (day 527)
```

**The `<18` column is zero in every year of the run.** The village has exactly one age cohort and a
countdown: mean age climbs monotonically 38.4 → 62.0 while population falls 34 → 0. From year 7
onward there are **no fertile women at all**; from year 11 there is no fertile pair of any kind, so
the last thirteen years are a formality. Note years 0–1, though: a *full* village, 12 fertile women
and 9 fertile men, and zero conceptions. **The reproductive failure precedes the demographic
collapse and does not depend on it.**

**Deaths by cause and age (whole run, all 34):**

| cause | n | mean age | min | max |
|---|---|---|---|---|
| hunger | 19 | 41.7 | 22.8 | 63.8 |
| illness | 15 | 42.0 | 22.0 | 62.2 |
| **age** | **0** | — | — | — |
| violence / childbirth | 0 | — | — | — |

The last inhabitant died of **illness at 62.2** — three months past the age at which
`ageEveryone` starts rolling, and still not by age.

**Founding cast alive at year 50: 0 — the world ended at year 23.9.** Births 0, of which reaching
adulthood 0, of which reproducing 0. **Property that changed hands by inheritance: coin and sacks
only, via `bequeath`; 0 `Inherited` events emitted; 7 of 9 owned places still held by dead people**
(§5).

---

## 4. Does anyone die of old age?

**The mechanism exists, is well shaped, and never fires in practice.**

`ageEveryone` (`src/world/survival.ts:517`) runs once a day at dawn (`tick.ts:304`), ages everyone
by `1/22` of a year, and rolls for everyone over 62:
`daily = min(0.06, (age−62)² / 26,000)` (`survival.ts:529`). Measured curve in §2: median 75.4,
max 92.5, universal death by ~110. **This is exactly the right shape for a century** — a
twenty-year-old of 1414 has a 53 % chance of being alive in 1469 and essentially none in 1489.

But in the live run **nobody died of age**: hunger (19) and illness (15) took all 34 at a mean age
of 42, the last of them of illness at 62.2. Old age is the one part of the century that is already
correct and the one that never gets a chance to matter.

Two smaller notes:

- The `Died` event from `ageEveryone` carries a place and `process: true` (`tick.ts:305-321`, fixed
  2026-09-01) — good. But **no memory row is written for anybody**: `react()` (`engine.ts:966`) is
  the only general memory writer and it fires on dyadic acts, not on world processes. **Nobody in
  the village remembers that anyone died.** There is no grief mechanism anywhere in `src/`.
- There is no infant or child mortality other than starvation, and no maternal mortality outside
  `birthOutcome`. If the birth rate is ever fixed, the pyramid will be unhistorically clean.

---

## 5. Inheritance — what actually passes, and what leaks

`die()` (`survival.ts:271`) does four things in order: mark dead → `bequeath` → close employment →
close bonds. `bequeath` (`survival.ts:195`) uses `heirOf` (`survival.ts:165`), which walks
`spouse → lover/betrothed → child → sibling`, first *living* match, ordered by bond strength.

| Thing | Passes? | Where / why not |
|---|---|---|
| **coin** | yes, to the heir; escheats to `world.treasury` with no heir | `survival.ts:200,205,232` |
| **inventory goods** | yes; escheats to `granary_stores` under `parish`, else to the bailiff | `survival.ts:206-261` |
| **land & buildings (`places.owner_id`)** | **no — never** | the only `UPDATE places SET owner_id` in `src/` is `seize_collateral`, `engine.ts:4600`. A dead man owns his farm for ever. |
| **debts / credits (`contracts`)** | no, never touched | `engine.ts:4533/4564/4609` are open/repay/seize/forgive only; no death path touches the table |
| **child-support obligations** | no, never closed | `keepOwed` skips a dead father (`tick.ts:855`) and the row stays open for ever |
| **employment** | cut, not transferred | `survival.ts:282` — an heir inherits a mill and no workforce |
| **office** | vacated correctly | `characters.office` is left set on the corpse but every reader filters `alive = 1` (`estate.ts:204`, `survival.ts:250`) |
| **standing (stored column)** | no | newborns get a hard-coded `0.5` (`birth.ts:322`) |
| **caste** | half | `casteOf` (`caste.ts:203`) = min(coin ceiling, `standingFor`+1). Coin is inherited so the *ceiling* passes; `standingFor` (`caste.ts:126`) counts owned places and who knows you, neither of which passes. **An heir inherits the purse and not the position.** |
| **family ties** | **destroyed** | `die()` sets `until = tick` on *every* bond (`survival.ts:283`) and `getBonds` filters `until IS NULL` (`relationships.ts:151`). The instant a father dies he stops being anybody's father. |
| **relationships / beliefs / memories about the dead** | orphaned | rows persist, `decayFeelings` keeps decaying them, nothing reads them as history |

**Three hard bugs on top of that:**

- **`endLife` does not bequeath and does not close anything.** `birth.ts:337` is a bare
  `UPDATE characters SET alive = 0`. It is the *only* path used for **death in childbirth**
  (`tick.ts:824`). A mother who dies giving birth keeps her coin and her stores in her corpse for
  ever, keeps an open spouse bond and open employment. Because `commitmentBrake`
  (`relationships.ts:1491`) iterates `getBonds` with **no `alive` check**, her widower is braked
  from every future rung by a wife who is dead.
- **`Inherited` is emitted on exactly one death path.** `grep "'Inherited'" src/` → `tick.ts:360`,
  the hunger branch only. Old age, illness, violence and childbirth move an estate **silently**: no
  event, no place, no witness, no chronicle line, no memory. Over a century the single most
  consequential recurring social event in a village leaves no public trace at all.
- **`heirsOf` (`relationships.ts:973`) has zero callers in `src/`.** It is a second, wider
  definition of who may inherit (parent | sibling | spouse) that competes with `heirOf` and is dead
  code. Two definitions of "who inherits" is one too many for a century.

**Measured leak, 34 people, 12 game years:** **7 of 9 owned places are held by dead people**; the
one active `contract` has a dead party; 32 deaths produced **0 `Inherited` events**.

**At 300 people over a century** the same code runs on ≈ 400 deaths (300 ÷ 75 × 100) in a healthy
village and far more in a hungry one. Extrapolating the measured behaviour: **essentially 100 % of
land ends the century owned by corpses**, every loan ever written stays `active` against a dead
debtor, and the escheat path — the only part that works — catches coin and sacks only. A century of
deaths does not expose these leaks gradually; it converts them into the world's steady state.

---

## 6. Social inheritance — and the trap

**Nothing today copies relational or reputational state across a birth or a death.** Verified two
ways: by search (`bearChild` writes no `relationships`, `beliefs`, `memories` or `suspicions` row;
no death path writes one either) and by probe — the child in `gen-chain.ts` was born with
**0 relationships, 0 beliefs, 0 memories** and `standing = 0.5`. The forbidden
`child.rivalry = parent.rivalry` does not exist in this codebase. Good.

What is *also* absent is any lawful version of it. *"His father betrayed our father at Lipany"*
cannot be said today because:

- Nobody forms a memory of a death (§4). Nobody forms a memory of an inheritance (§5).
- The parent bond is closed the moment the parent dies, so ancestry is not queryable from `bonds` at
  all after one generation.
- There is no parent→child `told` channel: `heardThat` (`beliefs.ts:318`) is reached only through a
  `gossip` act between two co-present people, and nothing proposes `gossip` toward a child.

**The lawful path is already built and is one hop from working**, using the claim/belief machinery
that landed on 2026-09-01:

1. **Lineage lives in the event log, not in `bonds`.** `Born` rows (`actor_id` = mother,
   `target_id` = child) are append-only and survive every death (ADR-0005). A `parentageOf(id)` that
   reads events rather than open bonds restores ancestry across a century at zero schema cost. This
   is strictly better than un-closing the bond: a bond means "a live relationship", and a dead
   father is not one.
2. **Family memory is a `claims` row, not a copied number.** A parent telling a child what happened
   is exactly `gossip`: a `claims` row (`asserted_by` = parent, `heard_from` = whoever told *them*,
   `hops` + 1, reduced `confidence`) and a `told` belief in the child with `source_character_id`
   pointing at the parent. The distortion machinery — `heardThat`, `HOP_DECAY`, `credenceOf`
   (`beliefs.ts:281-332`) — already does the right thing. The grandson believes *"my grandfather
   said Ordo's people betrayed us"* at `hops = 2` and low confidence, which is what a hundred-year
   grudge actually feels like, and `/api/why` can walk it back to the original event.
3. **Rivalry is then *earned* from the belief**, through the step-5 path that already exists: a
   belief of the right kind landing about somebody you are bonded to applies a stimulus.
   `feelingDelta` (`relationships.ts:347`) already has `betrayed`, `falseAccusation`,
   `trueAccusation`. Nothing new is invented; the number is computed from what the person was told,
   never copied from a parent's row.

The one missing piece is a **way of telling a child** — most cheaply, letting the existing `gossip`
candidate generator fire toward one's own children between `MINDED_AGE` and `ADULT_AGE`. That is a
candidate-generator change, not a new mechanic, and it satisfies ADR-0016 invariant 3 by
construction.

---

## 7. Households

**A household exists as a *derivation* and nowhere as an *object*.**

- `householdOf(db, id)` (`birth.ts:588`) derives `{members, providers, dependents}` from open
  `spouse`/`betrothed` bonds plus children under `WORKING_AGE`. `shareAHousehold` (`birth.ts:613`),
  `contextOfChild` (`birth.ts:623`) and `keptBy` (`birth.ts:669`) build on it, and `childrenAreFed`
  (`tick.ts:585`) is a real caller. The reasoning in the file header — *a household is a shared
  larder, not a feeling* — is the right idea.
- It has **no dwelling, no head, no common store, no name and no continuity across a death.** Since
  `die()` closes every bond, a household evaporates at the first funeral: the widow's `householdOf`
  returns her alone, and the farm she lived on is still owned by her husband's corpse.
- **The schema for a real household already exists and is completely empty.** `houses (id, name,
  head_id, coin)` — `src/core/db.ts:108` — has **zero INSERTs anywhere in `src/`**; the only
  reference is `SELECT SUM(coin) FROM houses` in the admin panel (`src/adapter/admin.ts:230`).
  `characters.house_id` (`db.ts:130`) is written as `NULL` by all three character-creating sites
  (`seed/village.ts:434`, `adapter/server.ts:879`, `birth.ts:316`) and read by nothing but the
  hydrator (`engine.ts:789`).

**Can a household be derived rather than added?** Yes — the minimum is three writes to tables that
already exist, and no new entity:

1. **Give the empty `houses` table rows.** One row when a `spouse` bond forms (`applyConsequences`
   `case 'bond'`, `engine.ts:~1345`), `head_id` = the elder party; set `characters.house_id` on both
   and on every child at `bornToday` (`tick.ts:769`). Membership then survives a death, because a
   column is not a bond.
2. **Let a dwelling or a field be owned by a house.** `places.owner_id` is already an untyped id;
   pointing it at a `hou_*` id costs a widened lookup in `world.place` / `world.stock`, not a
   migration. This is what makes *"the farm that once belonged to the family my grandfather
   quarrelled with"* a queryable fact in 1514.
3. **Make `bequeath` move headship, not only coin.** `heirOf` already ranks spouse → child →
   sibling; the same walk sets the new `head_id`. Land then passes because the *house* never died.

That is also the honest answer to the owner's population arithmetic. At 300 people the levy question
— *whose* labour was lost, which farm is short a pair of hands, whether the bailiff shielded his own
— is a `house_id` query, and it is unanswerable without one.

---

## 8. The player across a century — four options, costed (comparison only, no decision)

Facts that constrain all four, established by reading the code:

- `accounts` / `sessions` live in **their own file** (ADR-0014, `openAccountsDb`, `db.ts:482`). The
  only link into the world is `characters.account_id`, nullable, pointing outward (ADR-0009).
- `resolveCharacter` (`server.ts:2414`) → `characterForAccount` (`auth.ts:349`), whose SQL is
  `... WHERE account_id = ? AND alive = 1 ORDER BY rowid DESC LIMIT 1`.
- **There is therefore no GAME OVER today, and no continuity either.** When a player's body dies the
  lookup returns nothing, every endpoint answers `401 not_embodied`, and the client falls back to
  the entry screen (`public/index.html:3083`). `/api/join` refuses only if a *living* body exists
  (`server.ts:809`), so the account may immediately take a **new, unrelated 30-year-old stranger**.
  The death is not narrated, not inherited and not connected to anything.
- `/api/join` only ever **INSERTs** a new row (`server.ts:876-912`). There is no path anywhere that
  attaches an account to an **existing** character.

| Option | What the code already gives | What must be built | What breaks | Death without children | ADR-0016 §4 (no player privilege) |
|---|---|---|---|---|---|
| **(a) one character, 100 years** | nothing | suspend `ageEveryone` for `mind != 'native'`, or grant a 100-year span | the measured curve is universal death by 110 and median 75 (§2); exempting one person is precisely a privilege no native mind has | n/a | **violated outright.** Rejected on the invariant, not on cost. |
| **(b) continue as an heir on death** | `heirOf` (`survival.ts:165`) already names the heir; `account_id` is a nullable column that can simply be re-pointed; `already_embodied` guards only the living | a `POST /api/succeed` that sets `account_id` on the heir and clears it on the corpse; a death screen; the heir becomes `mind = 'human'`, so `mayWorldInitiate` (`relationships.ts:1061`) stops answering for them — correct, and free | the heir was a native with a running life; the player inherits their bonds, standing, debts and enemies mid-stride — which is the *feature*. Nothing in the schema resists it. | **the hard case.** `heirOf` returning null leaves the account nothing. Fallback: widest living kin from the `Born` event log (§6.1), then a stranger — i.e. option (d). | **clean.** A native heir already inherits; the player is doing what the world does. |
| **(c) the lineage persists, a character is a mortal role** | `houses` (§7) is exactly this shape and is empty; `account_id` would move to `houses.account_id` | §7's three writes, plus succession-on-death choosing among house members, plus a UI about a family rather than a person | the largest surface: all 23 `resolveCharacter` call sites become "the account's *current* body in its house". Honest design risk: a player attached to a lineage may care less about any one person, which is the opposite of what the intimacy layer is for. | a house with no members is extinguished and the account founds a new one — a real medieval outcome that reads as one | **clean, and the strongest of the four**: a native household already outlives its members. |
| **(d) nothing structural; make today's behaviour legible** | *everything* — this is what already happens | a death screen naming who inherited (needs §5's missing `Inherited` event) and offering "take a body" again | nothing; but the century becomes a hundred years of unrelated strangers, which is the thing the owner said the design is not | already handled | clean, and empty |

**The comparison the code actually makes.** (a) is refused by ADR-0016 invariant 4 and by the
measured mortality curve. (d) is what ships today. The real choice is **(b) vs (c)**, and it is a
choice about *how much* of §7 to build: (b) needs one endpoint plus the `Born`-event ancestry walk;
(c) needs (b) plus the `houses` writes. **(b) is a strict subset of (c)** — building (b) first is
not a detour.

At 300 people, as the owner notes, (b) stops being a special case: `heirOf` finding nobody is rare
in a village with hundreds of cousins, especially once ancestry is read from the event log rather
than from bonds that death closes.

**One thing all four need first**, and it is in §1: if no child is ever born there is no heir, no
lineage and no house, and every option collapses to (d).

---

## 9. Forgetting over a century

**What decays today**

| Layer | Mechanism | Where |
|---|---|---|
| relationship dimensions | `decayFeelings`, per-dim 0.4 %–3.2 %, slowed up to ~7× by a bond or a rung | `relationships.ts:736`, `DECAY_RATE:609` |
| belief in **shelf stock only** | `confidence × max(0, 1 − age/(STALE_AFTER×2))`, `STALE_AFTER = 6` phases | `beliefs.ts:137` |
| rumour credence **at the moment of telling** | `HOP_DECAY ** (hops−1)` × speaker confidence × trust | `beliefs.ts:285,328` |

**What never decays, ever**

| Layer | Evidence |
|---|---|
| **`memories.faded`** | **no `UPDATE memories` and no `SET faded` anywhere in `src/`.** Every reader filters `faded = 0` (`native.ts:2611`, `speech.ts:105`, `server.ts:2053,2129`, `retreat.ts:312`) and nothing ever sets it. Measured: 1,186 memories, **0 faded**. Memory is an unbounded, permanent, undifferentiated append-only log. |
| **social belief confidence** | `whatTheyThink` (`beliefs.ts:371`) and `socialKnowledge` (`beliefs.ts:411`) read `b.confidence` **raw**. The age term exists only in `believedStock` (`beliefs.ts:117`). A rumour heard in 1414 is held at exactly the same confidence in 1514. |
| **suspicion** | `suspicions` is insert-and-accumulate only: `ON CONFLICT DO UPDATE SET weight = MIN(1.0, weight + excluded.weight)` (`crime.ts:148`). No `UPDATE`, no `DELETE`, no decay anywhere in `src/`. `markSolved` (`crime.ts:326`) touches **`crimes.solved_tick` and nothing else.** Measured: 118 suspicions, mean weight 0.837, oldest still at full weight from tick 113 — and **36 of them attach to crimes that have been solved**. |
| **feelings toward the dead** | `relationships` rows to a corpse are never closed and keep decaying toward zero; nothing marks them as history |

Over a century this produces a society of permanent enemies with perfect recall and no forgiveness —
the risk §6a of `docs/social-causality-architecture.md` names, now measured.

**The layers the owner named, mapped onto tables that exist.** None needs a new table; four need one
column or one expression.

| Layer | Table today | What to add | Half-life |
|---|---|---|---|
| **1. short-term experience** | `memories` where `salience < 0.4` | the `faded = 1` sweep that already has five readers waiting for it | days |
| **2. personal long-term memory** | `memories`, `salience ≥ 0.4` | fade toward a floor that scales with `|emotion|`; both columns already exist | years, never fully |
| **3. significant life events** | `events` (append-only, ADR-0005) + `FIRSTS` (`retention.ts:374`: first shift, first harvest, first sale, first hire, first kiss, first marriage, first child) | nothing structural — `FIRSTS` is already the right list and is player-only; make it a per-character read | never |
| **4. family memory** | `claims` + `beliefs.source = 'told'`, `hops`, `source_character_id` | the parent→child `gossip` path of §6 and a `hops`-aware confidence read | decays by `HOP_DECAY` per generation, which is exactly right |
| **5. public memory** | `beliefs` held by many + `suspicions` | **four decay rates**, as §6a already specifies: rumour-suspicion fast, witnessed slow, conviction very slow, disproven falls sharply *and turns on whoever spread it*. `suspicions.since` already carries the timestamp and nothing reads it. | months → decades |
| **6. chronicle / institutional record** | `chronicle` (`db.ts:402`), scoped by day and place | it exists and works, but drops events with no place — which is why `Died` was fixed on 2026-09-01. `Inherited` (§5) still never reaches it. | permanent |

The single highest-value change across all six is making `whatTheyThink` age-aware — one expression,
and it converts every social belief in the world from eternal to mortal.

---

## 10. Ordered findings

| # | Finding | Where | Severity for a century |
|---|---|---|---|
| 1 | `bearChild` writes `attracted_to = '[]'`; nothing ever writes it again → every village-born child is `bond.block.notDrawn` for life | `birth.ts:320` | **fatal** — generation 3 impossible |
| 2 | `nextRung` returns `bond.block.top` after `intimacy` and natives propose `lie_with` only through it → **one conception roll per couple, ever** (≈ 0.11 children/couple/lifetime vs 2.1 needed) | `relationships.ts:2485`, `native.ts:1897,1922` | **fatal** — no population size survives it |
| 3 | Ladder-blind `court` candidate re-courts every 2 phases, resetting `sinceTick` and holding `kiss` (`minPhasesSince: 4`) in `tooFast`. Measured 50 `Courted` / 0 `Kissed` | `native.ts:2036-2047` | **fatal in practice** |
| 4 | `places.owner_id` never transfers on death. Measured 7 of 9 owned places held by corpses at year 12 | absent from `survival.ts:195`; only writer is `engine.ts:4600` | **fatal at scale** — ~100 % of land ends the century in graves |
| 5 | `endLife` (the childbirth death path) neither bequeaths nor closes bonds/employment | `birth.ts:337`, called at `tick.ts:824` | high — estates buried; dead spouses keep braking the living via `commitmentBrake` |
| 6 | `Inherited` emitted only on the hunger path; 32 deaths produced 0 events | `tick.ts:360` | high — a century of successions leaves no public trace |
| 7 | Every bond is closed on death → ancestry unqueryable after one generation | `survival.ts:283`, `relationships.ts:151` | high — no "his grandfather" |
| 8 | Newborn motivation uses two non-`Motivation` keys | `tick.ts:764` vs `types.ts:176-188` | high — the next generation has no drives |
| 9 | No `sibling` bond outside the seed → `kinOf` does not bar full siblings | `tick.ts:769`, `seed/village.ts:527` | high in a closed village over 100 years |
| 10 | Social belief confidence never decays; `memories.faded` never set; suspicion never decays and `markSolved` clears nothing (36 live suspicions on solved crimes) | `beliefs.ts:371,411`; `crime.ts:148,326` | high — permanent enemies, unbounded memory |
| 11 | `houses` and `characters.house_id` are entirely dead — the household object the design needs already has a schema and no rows | `db.ts:108,130`; `admin.ts:230` is the only reader | medium — but the cheapest route to §7 and §8(c) |
| 12 | `contracts` and `child_support` never closed on death | `engine.ts:4533+`, `tick.ts:855` | medium, compounding over ~400 deaths |
| 13 | `heirsOf` has zero callers and competes with `heirOf` | `relationships.ts:973` | low — dead code, two definitions of "who inherits" |
| 14 | No memory is written for a death; no grief mechanism exists anywhere | `engine.ts:966` is the only general memory writer | medium — the village does not notice its own dead |

**Cheapest path to a century, in order:** #1 (one column), #2 (let `nextRung` re-offer `intimacy` to
an established couple), #3 (route the `court` candidate through `nextRung`), #8 (three key names),
then #4 and #5 (bequeath land; make `endLife` call `die`). Those six are small, and they are the
difference between a world that ends in year 12 and a world that has a second and a third
generation.

---

## Twelve-line summary

1. **A second generation is possible only by force**: the chain birth→adult→ladder→conception→birth
   completes in probe (`gen-chain.ts`), but only by driving `lie_with` past `nextRung`.
2. **A third generation is impossible**: `bearChild` writes `attracted_to = '[]'` (`birth.ts:320`),
   so every village-born child is `bond.block.notDrawn` for life — proven by counterfactual.
3. **`nextRung` gives a couple one act of intimacy, ever** (`bond.block.top`,
   `relationships.ts:2485`) ⇒ ≈ 0.11 children per couple per lifetime against 2.1 for replacement —
   short by ~19×, at any population size.
4. **The ladder is locked at `court`** by a ladder-blind `court` candidate (`native.ts:2036-2047`)
   that resets `sinceTick` every 2 phases against `kiss`'s 4: measured 50 `Courted`, 0 `Kissed`.
5. **Measured: 0 births, 0 conceptions, 0 kisses — and extinction on day 527, year 23.9 of 100**;
   the `<18` cohort is zero in every year; no fertile woman survives past year 7.
6. **A 300-person village needs ~4 births/year (1.9 conceptions per 100 adults/year)**; the ladder
   delivered 0.0 in ~117 adult-years.
7. **Old age works and never fires**: `ageEveryone` gives median death 75.4, max 92.5 — exactly the
   right century shape — but hunger (19) and illness (15) killed all 34 at mean age 42; **0 deaths
   of age** in the whole run.
8. **Inheritance moves coin and sacks and nothing else.** Land, buildings, debts, child-support,
   employment, standing and office do not pass; family ties are *destroyed* (`die()` closes every
   bond); `Inherited` fires only on the hunger path. Measured: 7 of 9 owned places held by corpses.
9. **`endLife`, the childbirth death, does not bequeath or close anything at all** — estates buried,
   dead spouses still braking the living.
10. **Households do not exist as objects.** `householdOf` derives one from bonds and dies with the
    first funeral; the `houses` table and `characters.house_id` exist and are entirely empty — a
    real household is three writes to existing tables, not a new entity.
11. **Player continuity: (a) breaks ADR-0016 §4 and the mortality curve; (d) is what ships today
    (silent `not_embodied`, rejoin as a stranger); the real choice is (b) heir-succession — one
    endpoint plus a `Born`-event ancestry walk — or (c) lineage-as-object, which is (b) plus the
    `houses` writes.** (b) is a strict subset of (c).
12. **Forgetting: only relationship dims and shelf-stock belief decay.** `memories.faded` is never
    set (1,186 memories, 0 faded), social belief confidence never ages, suspicion only accumulates
    and `markSolved` clears nothing (36 live suspicions on solved crimes). The six layers map onto
    `memories` / `events`+`FIRSTS` / `claims`+`beliefs.hops` / `suspicions` / `chronicle` with no
    new table.
