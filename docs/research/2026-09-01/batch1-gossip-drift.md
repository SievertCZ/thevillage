# Batch 1 — the village gets a mouth, and its wants stop being absorbing

**Actor:** Claude Code (`actor_type: claude`) · **Source:** claude · **Project:** Living Village
**Date:** 2026-09-01 · **Serves:** ADR-0016, `docs/social-causality-architecture.md` §6 steps 1 and 2
**File touched:** `src/agent/native.ts` — and nothing else.

---

## What was done

### Task 1 — `gossip` joins the candidate set (station 5, CLAIM)

Three additions, all in `src/agent/native.ts`:

1. `SECRECY` + `tellingWorth(world, self, k)` + `WORTH_TELLING`, beside `damp`.
   `tellingWorth` is deliberately the **same arithmetic** as the `gossip` consequence at
   `relationships.ts:2200-2236` — `curiosity * 0.6 + rivalry * 0.5 + secrecy * 0.35 +
   socialOpenness * 0.2 - affection * 0.5`, cut at 0.45, the same floor a witness applies
   before they will carry a thing at all. Two rules for the same act in two files with two
   answers is how a village ends up with two different ideas of who talks.
   The one thing added on top: the whole term is scaled by `k.confidence`, so you do not
   pass on what you barely credit. `SECRECY` is what makes the mundane cheap
   (`works_for` 0.05) and a scandal expensive (`unfaithful`, `took_bribe`, `stole` 1.0):
   who works for whom travels only via the genuinely curious, scandal travels widely.

2. `rumours` — `socialKnowledge(world, self.id, 10)` read **once per phase**, outside the
   loop over the room, because what is worth telling is a fact about the teller and the
   news, not about who is listening. One query, not one per (listener × item).

3. One `gossip` candidate per listener, beside `speak`, scored
   `(0.18 + worth * 1.5) × (0.4 + familiarity * 0.9 + max(0,trust) * 0.3) × discretion ×
   crowd × damp(gossip→this person) × damp(gossip→anybody, 8 ticks)`.
   `crowd` is the same `1/sqrt(others)` correction the greeting carries — one person's
   readiness to talk is a fact about them, not about how many ears are in the room. The
   second damper is the charity damper: nobody is a rumour mill.

**The two decisions the brief asked to be made explicitly:**

- **A person does not gossip to the subject of the gossip. Hard exclusion, not a penalty.**
  `rumours.find((r) => r.k.subject !== o.id && r.k.object !== o.id)`. Telling a man his own
  business to his face is a different act with a different cost, and the grammar already has
  two of them (`accuse`, `threaten`). It would also hand him a `told` belief *about himself*
  weaker than the certainty he already has, which is nonsense the belief table should never
  hold.
- **Gossiping about somebody who is standing there is allowed and made rare.** `gossip` is a
  `local` act — everyone present witnesses it, the subject included — so the score is
  multiplied by `discretion = 0.15 + (1 - riskAversion) * 0.3` when the subject or the object
  is in the room. The discreet drop their voice and wait for another afternoon; somebody with
  little enough caution says it anyway. Forbidding it outright would remove the scene where a
  man hears his own name, and the grammar permits it for the player (I-4).

Nothing here reads world truth. `socialKnowledge` reads the teller's own `beliefs` rows; the
relationship dims are the teller's own feelings; `world.character(k.object)` only asks whether
the object of a proposition is a person at all (it is a good for `stole`). The listener's mind
is never read — which is why a teller can and does waste breath on somebody who already knows.

### Task 2 — `driftMotivation` stops being an absorbing state (station 1, CHARACTER)

Four changes:

1. **The reserve now counts convertible stores.** `security = st.reserve + Σ inv[g] × FOOD_DAYS[g]`
   — the same arithmetic as `mealsInHand` in `candidates()`, off the same table.
   **The character agent's report is confirmed, and it is worse than reported** (numbers below):
   at day 15, 8 of 34 people were drained as "starving" while holding 3–11 days of food, and at
   day 45 Hale Dorn was drained every morning while sitting on **1,880 days of food**.
2. **Recovery is the same size as the loss.** `RATE = 0.12` in **both** directions, where it
   was 0.12 down against 0.012 up. The `reserve >= 5` cliff — which a village living on
   porridge (grain = 1 day) almost never cleared — becomes a ramp,
   `ease = clamp01((security - 1) / 4)`, so one day's grain in hand is not yet ease and a full
   barn is. Between 0 and 1 nothing moves in either direction.
3. **Every axis has a path back.** Recovery goes to all eight non-SURVIVAL axes, not three.
   KIN, FAITH, VENGEANCE, INTIMACY and POWER had no route home at all.
4. **Where the weight lands is decided by nature.** New `appetite(sensitivities)` weights the
   spread (`statusSensitivity` → STATUS/POWER, `commitmentStrength` → KIN, `socialOpenness` →
   INTIMACY, `curiosity` → LEGACY, `lossAversion` → WEALTH, `riskTolerance` → VENGEANCE),
   blended 0.6/0.4 with whatever shape the person has left. An even spread would have handed
   every comfortable villager the same comfortable personality, which is the erasure this fix
   exists to undo wearing better numbers. `SURVIVAL` is floored at 0.10 — comfort quietens it,
   nothing ends it. The `WEALTH → STATUS/POWER` rule keeps its old, slower `0.012`.

**Hunger was not weakened.** The drain is still 12 % of every other want per day, and it still
fires the moment `security <= 0`. Seven of the ten survivors at day 45 are still being drained,
because at reserve −4 with two sacks in the bag they really are starving. What changed is that a
man with a full barn is no longer counted among them.

Together with task 1 these are also the **first two reads of `sensitivities` by cognition in the
project's history** (`docs/social-causality-architecture.md` §3.1: "`src/agent/native.ts` contains
zero reads of `nature` or `sensitivities`").

---

## Method

`node --no-warnings src/run.ts --fresh --days N --seed 777 --db <scratch>/…` at N = 3, 15, 45.
Port 8787 and `data/world.sqlite` untouched throughout.

The BEFORE numbers are not quoted from the reports: the whole `src/` tree was copied to
`<scratch>/before-src/` and `native.ts` there was mechanically reverted to its pre-batch state,
then run at the same three horizons with the same seed. The reverted copy reproduces the original
run exactly — **4274 acts, 690 refused, tick 180** — so the two columns below differ only by these
two changes.

Measurement scripts (scratch, not project files): `measure-b1.mjs`, `story-probe.mjs`,
`worth-probe.mjs`, `rank-probe.mjs`, `revert.mjs`. Note that `<scratch>/before-src` was afterwards
re-used for the isolated test run in §5 — its `native.ts` now holds the *after* version; re-run
`revert.mjs` against it to get the baseline tree back.

The batch 2 agent was editing `beliefs.ts`, `engine.ts`, `db.ts` and `types.ts` in the same tree
from 20:19 onward. Every world measured here was launched before that (Node reads its modules at
process start), so no BEFORE/AFTER number below is contaminated by their work.

---

## 1. `Gossiped` events

| day | before | after |
|---|---|---|
| 3 | 0 | 2 events · 2 tellers · 1 subject · 2 listeners |
| 15 | 0 | 13 events · 11 tellers · 5 subjects · 8 listeners |
| **45** | **0 · 0 tellers · 0 subjects** | **44 events · 20 tellers · 9 subjects · 16 listeners** |

By kind at day 45: `skimmed` 34, `works_for` 6, `stole` 4. 20 of the 44 landed a new belief; the
other 24 were told to somebody who had witnessed the same thing and already held it at confidence
1.0. That waste is correct and not a defect — a teller cannot read the listener's mind (I-1).

Rate: about one rumour a day in a village of 34, roughly 1.3 acts per person over 45 days.
`gossip` is the 10th most common accepted act, below `steal` and above `court`. It is one
plausible thing to do, not the thing everyone does.

## 2. Beliefs sourced `told` rather than `witnessed`

| day | before | after |
|---|---|---|
| 3 | 0 told / 229 | 0 told / 235 |
| 15 | 0 told / 398 | 3 told / 366 |
| **45** | **0 told / 589 (0 of 188 social)** | **18 told / 617 (18 of 174 social)** |

`told` beliefs have existed in this codebase's live history for the first time. Confidences run
0.04 to 0.75 — the hearer's trust in the teller, not the teller's certainty.

**A two-hop chain, unauthored, day 35 → day 43:**

```
d35 t139  Tovin Ashe  -> Pell Ordo   "Elara Finn stole grain"   Pell believes it at 0.75
d43 t169  Pell Ordo   -> Dren Coll   "Elara Finn stole grain"   Dren believes it at 0.18
```

Pell Ordo passed on something he had only been told, and Dren Coll ended up believing it
differently from the man who told him. That is the middle of the acceptance test in §6, running
with no LLM call anywhere near it.

## 3. Motivation distribution (mean / sd per axis, living characters)

| axis | d3 before | d3 after | d15 before | d15 after | d45 before | d45 after |
|---|---|---|---|---|---|---|
| SURVIVAL | 0.192 / .097 | 0.177 / .075 | 0.324 / .114 | **0.114 / .039** | **0.887 / .258** | **0.658 / .327** |
| WEALTH | 0.123 / .064 | 0.122 / .063 | 0.022 / .047 | 0.027 / .062 | 0.003 / .007 | 0.023 / .051 |
| POWER | 0.097 / .054 | 0.102 / .053 | 0.123 / .059 | 0.161 / .061 | 0.018 / .049 | 0.050 / .054 |
| KIN | 0.130 / .056 | 0.137 / .058 | 0.109 / .050 | 0.147 / .063 | 0.022 / .050 | 0.075 / .090 |
| STATUS | 0.163 / .045 | 0.159 / .043 | 0.180 / .063 | 0.220 / .053 | 0.033 / .096 | 0.074 / .079 |
| FAITH | 0.054 / .056 | 0.057 / .056 | 0.044 / .042 | 0.063 / .054 | 0.007 / .010 | 0.025 / .021 |
| VENGEANCE | 0.031 / .028 | 0.034 / .028 | 0.027 / .026 | 0.039 / .029 | 0.007 / .007 | 0.027 / .040 |
| LEGACY | 0.067 / .052 | 0.064 / .051 | 0.056 / .035 | 0.072 / .049 | 0.014 / .033 | 0.026 / .023 |
| INTIMACY | 0.142 / .073 | 0.148 / .074 | 0.116 / .057 | 0.157 / .075 | 0.009 / .016 | 0.043 / .040 |
| **entropy** | **1.949** | **1.976** | **1.766** | **1.901** | **0.344** | **1.009** |
| **SURVIVAL > 0.9** | 0 of 34 | 0 of 34 | 0 of 34 | 0 of 34 | **11 of 13** | **4 of 10** |

Entropy at day 45 rises 0.344 → 1.009. The day-45 cohort is ten famine survivors, so the mean
still leans hard on SURVIVAL, and it should: those four above 0.9 are at reserve −4 and −5 with
nothing in the bag. The state is no longer absorbing, which is the point — Hale Dorn goes from
SURVIVAL 0.86 to SURVIVAL 0.10 / KIN 0.27 / WEALTH 0.17 / VENGEANCE 0.14, and Dren Coll ends the
run a whole person (STATUS 0.27, KIN 0.22, POWER 0.18) rather than a hungry one.

**The unmilled-hoard finding, verified:** people with `reserve <= 0` but food in hand, i.e. drained
as starving by the old code while provisioned —

| | before d15 | before d45 |
|---|---|---|
| wrongly drained | **8 of 34** (holding 3.4–11.1 days) | **3 of 13** — incl. **Hale Dorn, reserve −2, holding 1,880 days of food** |

## 4. Somebody who did something they would not have done before

**Hale Dorn**, the richest man in the village, on the same seed and the same 45 days:

| | before | after |
|---|---|---|
| food reserve at d45 | **−2**, while holding 1,880 days of food | **+6** |
| coin | 11.2 | 37.4 |
| motivation | SURVIVAL 0.86, KIN 0.04, WEALTH 0.03 | **KIN 0.27, WEALTH 0.17, VENGEANCE 0.14, SURVIVAL 0.10** |
| acts | move 64, gift 29, eat 19, work 14, hire 10 | move 92, gift 29, eat 18, hire 7, **gossip 3** |
| what he knows | 0 things anybody told him | on **day 30** Sela Ward told him, in the Central Square, that **Pell Ordo has been skimming the café** — he holds it at 0.75 |

In the baseline Hale Dorn is a man who has cornered the parish's grain and is nonetheless counted
starving every morning, so by week two he wants nothing but food and the caste ladder reads a
village with no ambition in it. In the after run he is fed, he is a man with a family, a fortune
and a grudge again, and he stands in the square hearing about the café keeper.

Second, smaller, and worth naming because it is the loop closing: **Tovin Ashe** dies of hunger in
both runs — but in the after run he is told three separate things by three separate people before
he goes, and passes one of them (Elara Finn and the grain) to Pell Ordo, who passes it to Dren
Coll after Tovin is dead. Something he knew outlived him. Nothing in the world authored that.

## 5. `npm test`

**221 pass / 1 fail, 222 tests. No change.** Run twice, because the batch 2 agent was editing
`beliefs.ts`, `engine.ts`, `db.ts` and `types.ts` in the same tree while this ran:

- **Live tree** (`npm test`, both batches present, 706 s): 221 pass / 1 fail.
- **Isolated** — batch 1's `native.ts` on top of the pre-batch-2 copy in `<scratch>/before-src`,
  same 222 tests, 655 s: **221 pass / 1 fail**, the same one.

So the result is attributable: these two changes break nothing, and the combined tree was green
apart from the known failure at the moment it was measured.

The one failure is the known food-chain bug and is not mine:

```
test\chain.test.ts:345  ✖ theft is rare because people can eat, not because it was made expensive
  forty-four days should not be sixty thefts.
  seed 20260827: 60 thefts, 21 of 34 alive (0.62)
  seed 7:        68 thefts,  5 of 34 alive (0.15)
  seed 991:      40 thefts,  9 of 34 alive (0.26)
```

Same test, same three seeds, same shape of failure as before the batch. Nothing else moved.

One number worth stating plainly because it is adjacent to that bug: on seed 777 the death toll
at day 45 goes **21 → 24 of 34**, and the causes are hunger 8 → 9 and illness 13 → 15. The village
does slightly *more* work and eats slightly more (`work` 347 → 368, `eat` 684 → 687, 4274 → 4367
accepted acts), so this is the chaotic reshuffling of who dies in an already-failing food chain
rather than a cost imposed by these two changes — but it is a real number and the food-chain fix
should be re-measured against it.

---

## What was deliberately not done

- No refactor beyond the two tasks; no new dependency; no file but `native.ts` touched.
- `heardThat`, the `gossip` handler, `claims`, `hops` and the `>=` guard are batch 2's and were
  left exactly as found.
- No `lie`. `tellingWorth` only ever selects from what the teller actually believes, which is the
  handler's own precondition (`nothing_to_tell`).

## Handoff to the batch 2 agent

1. **Intent shape.** The generator emits `{ type: 'gossip', params: { to: <characterId>,
   about: <propositionId> } }` — the raw `propositions.id`, not the `kind:subject:object` form
   the handler also accepts. If step 4 inserts a `claims` row, key it off `held.propositionId`
   and it lines up with no change here.
2. **Measure `landed`, not `Gossiped`.** 24 of 44 tellings did not land, because both parties had
   witnessed the same event and `heardThat` refuses hearsay against confidence 1.0. Relaxing
   `>=` to `>` will not change those (witnessed confidence is 1.0, credence tops out at 0.75) and
   should not: it is I-1 doing its job. The number that shows CLAIM is live is `payload.landed`
   and the count of `beliefs.source = 'told'`.
3. **Confidence composes cleanly.** `tellingWorth` already multiplies by the teller's own
   confidence, so a half-believed thing is proposed half as eagerly. When step 3 multiplies
   *credence* by the speaker's confidence as well, distance-decay is `worth × credence` and needs
   no counter-tuning on my side. My gate is `>= 0.45` on worth; that is the only number of mine
   that interacts with yours.
4. **A `stole` proposition's subject is sometimes the VICTIM.** `engine.ts:4319` writes
   `sawThat(victim, 'stole', seen ? actor.id : victimId, good, seen ? 1 : 0)` — when the victim
   did not see the thief, the subject is the victim and the **value is 0**. The run contains
   `Orin Vask -> Dov Alder "stole Orin Vask / grain"`, which is a man saying he was robbed, not a
   confession. **Step 5 must read `beliefs.value` before treating a `stole` belief as an
   accusation**, or `suspicionAgainst` will convict every victim in the village.
5. **Cost.** `socialKnowledge(…, 10)` now runs once per character per phase inside `candidates()`,
   and `whatTheyThink` issues two queries per row. A 45-day run is unchanged at ~2 minutes. If you
   widen the kind whitelist or the limit, that is where it lands.
6. `unfaithful`, `courting`, `owes`, `took_bribe` and `lied_to` are all on `SECRECY` and weighted
   to travel far — none of them occurred in this run, because nothing upstream writes them yet.
   The moment step 5 or the infidelity path produces one, it will move without further work here.

---

## Twelve-line summary

1. `Gossiped` events, 45 days, seed 777: **0 → 44**, by **0 → 20 distinct tellers**, about **0 → 9 distinct subjects**, heard by **0 → 16 listeners**. At day 15: 0 → 13; at day 3: 0 → 2.
2. Beliefs with source `told`: **0 of 589 → 18 of 617** (social beliefs: **0 of 188 → 18 of 174**). 20 of the 44 tellings landed a new belief; the other 24 were told to somebody who had already seen it, which I-1 makes unavoidable and correct.
3. Motivation entropy (mean over the living): day 3 **1.949 → 1.976**, day 15 **1.766 → 1.901**, day 45 **0.344 → 1.009**. Mean SURVIVAL: day 3 0.192 → 0.177, day 15 **0.324 → 0.114**, day 45 **0.887 → 0.658**.
4. People above SURVIVAL 0.9 at day 45: **11 of 13 → 4 of 10**. The four who remain are at reserve −4 and −5 with empty bags; they are starving, and the drain is correct for them.
5. Every axis now recovers. Day-45 means, before → after: KIN 0.022 → 0.075, FAITH 0.007 → 0.025, VENGEANCE 0.007 → 0.027, INTIMACY 0.009 → 0.043, POWER 0.018 → 0.050.
6. The unmilled-hoard report is **confirmed and understated**: before the fix, 8 of 34 people at day 15 were drained as starving while holding 3–11 days of food, and Hale Dorn was drained at day 45 while holding **1,880 days of it**.
7. Hunger was not weakened: the drain is still 12 % per day and still fires at `security <= 0`; 7 of the 10 survivors at day 45 are still under it.
8. The villager: **Hale Dorn** ends the run fed (reserve −2 → +6), rich (11.2 → 37.4 coin) and himself again (SURVIVAL 0.86 → 0.10; KIN 0.04 → 0.27) — and on day 30 Sela Ward tells him in the square that Pell Ordo has been skimming the café. He holds it at 0.75. In the baseline nobody in the world's history had ever been told anything.
9. Unauthored two-hop chain, day 35 → day 43: Tovin Ashe → Pell Ordo (0.75) → Dren Coll (0.18). Information travelled second-hand and arrived weaker, which is §6's acceptance test running for real.
10. `npm test`: **221 pass / 1 fail, unchanged** — run twice, once on the live tree with batch 2's edits present and once isolated on a batch-1-only copy, identical both times. The single failure is still `chain.test.ts` "theft is rare", the known food-chain bug, on the same seeds. Adjacent number to watch: seed-777 deaths at day 45 go 21 → 24 of 34 (hunger 8 → 9, illness 13 → 15) while the village works and eats slightly *more* — chaotic reshuffling inside an already-failing food chain, not a cost of these changes, but it should be re-measured when that chain is fixed.
11. Handoff, most load-bearing item: **`stole` propositions can have the VICTIM as subject with `value = 0`** (`engine.ts:4319`). Step 5 must read `beliefs.value` before treating one as an accusation, or every robbed man becomes a suspect.
12. Handoff, second: my intents pass `about = propositions.id`; `tellingWorth` already scales by the teller's confidence, so step 3's credence-times-confidence composes with it and needs no counter-tuning in `native.ts`.
