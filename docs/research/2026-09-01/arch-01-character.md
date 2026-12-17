# arch-01 — The character and desire layer

**Method.** Static read of the tree at `C:\Users\Jan\PhpstormProjects\Living Village` plus three
worlds of my own, all seed 777, all in scratch. Never touched `data/world.sqlite` or port 8787.

```
node --no-warnings src/run.ts --fresh --days 45 --seed 777 --db <scratch>/arch-character.sqlite
  -> tick 180, day 46. 4274 acts, 690 refused (86% accepted). 13 of 34 alive.
     deaths: 8 hunger, 13 illness.
node --no-warnings src/run.ts --fresh --days 10 --seed 777 --quiet --db <scratch>/arch-char-d10.sqlite
node --no-warnings src/run.ts --fresh --days  3 --seed 777 --quiet --db <scratch>/arch-char-d3.sqlite
```

Every "0 rows", "never fires", "collapses to" below is measured off those files.

---

## 1. What a character actually IS today

### 1.1 The whole of the persistent person

`characters` (`src/core/db.ts:115-158`) is the only table that carries anything psychological.
Every column that could be called personality, values, wants, fears or secrets:

| column | type | who writes it | who reads it | verdict after 45 days |
|---|---|---|---|---|
| `nature` | one of 6 strings | seed `src/seed/village.ts:436`, onboarding `src/adapter/server.ts:885`, birth `src/world/tick.ts:754` | `src/agent/speech.ts:156` (one word in an LLM prompt) and nothing else | **never updated by anything** — no `UPDATE ... SET nature` exists in `src/` |
| `sensitivities` | JSON, 7 floats | same three writers, always a verbatim copy of the `NATURES` template | `src/world/engine.ts:989,992` only | **never updated** — 34 rows, exactly **6 distinct blobs**, one per nature card |
| `motivation` | JSON, 9 floats | seed `village.ts:413-424`, `driftMotivation` `src/agent/native.ts:2578` | `native.ts:113`, `caste.ts:250,279`, `goals.ts:63` | 34 distinct values, but see §2.3 — it collapses |
| `needs` | JSON, 6 floats | `driftNeeds` `native.ts:2619` + 5 act handlers | `native.ts:116` | see §1.4 |
| `risk_aversion` | float | seed only (`riskAversionFrom(nature)` for majors, `0.35 + rng*0.4` for minors, `village.ts:478`) | 8 sites in `native.ts` | **never updated** — no `SET risk_aversion` in `src/` |
| `standing` | float | many | many | real, moves |
| `office` | 5-value enum | elections | many | real |
| `tier` | 0..3 | seed | display | frozen at seed |
| `gender`, `attracted_to`, `age_years`, `condition`, `coin`, `food_days` | — | — | — | body, not character |

There is **no column, and no other table, for a value, a fear, a secret, a boundary, an
occupation-as-identity, a family role, or a biography.** The person's whole inner life is
`nature` (1 of 6 words) + `sensitivities` (a deterministic function of `nature`) + `motivation`
(9 floats) + `needs` (6 floats) + `risk_aversion` (a deterministic function of `sensitivities`).

The three type-level anchors: `MOTIVATIONS` at `src/core/types.ts:177-188`, `NEEDS` at
`types.ts:190-191`, `SENSITIVITIES` at `src/core/nature.ts:29-37`, `Character` at
`types.ts:199-254`.

### 1.2 What the seed actually fills in — real rows

Six tier-3 characters get a hand-written motivation vector (`village.ts:203-301`). Eighteen
"minor" inhabitants (`MINOR_NAMES`, `village.ts:306-310`) get a **randomised** one from the
same four-key template for all eighteen (`village.ts:471-477`):

```
motivation: {
  SURVIVAL: 0.3  + rng.next() * 0.15,
  WEALTH:   0.15 + rng.next() * 0.15,
  KIN:      0.12 + rng.next() * 0.15,
  INTIMACY: 0.1  + rng.next() * 0.2,
  STATUS:   0.08 + rng.next() * 0.1,
}
```

POWER, FAITH, VENGEANCE and LEGACY are never named for a minor at all — they get the
`?? 0.05 / ?? 0.03` defaults at `village.ts:416,419-421`. So **eighteen of the thirty-four
inhabitants are the same five-axis creature with different dice.** Nature for a minor is
`rng.pick([...six cards...])` (`village.ts:470`) and is unconnected to their motivation.

Real rows from my day-45 world:

```
ch_bela   Bela Ruskin   nature=ambitious  sens={socialOpenness:.55,trustSensitivity:.5,lossAversion:.6,
                                                commitmentStrength:.4,statusSensitivity:.85,
                                                riskTolerance:.7,curiosity:.6}
ch_elara  Elara Finn    nature=guarded    sens={socialOpenness:.25,trustSensitivity:.4,lossAversion:.55,
                                                commitmentStrength:.7,statusSensitivity:.45,
                                                riskTolerance:.35,curiosity:.45}
ch_hale   Hale Dorn     nature=guarded    sens={ ...identical to Elara, byte for byte... }
```

`SELECT sensitivities, COUNT(*) FROM characters GROUP BY sensitivities` returns **6 rows for 34
people**: guarded x6, watchful x3, pragmatic x6, ambitious x5, devoted x7, warm x7. Two people
with the same card are the same person on the inside, permanently. The file that defines them
says the opposite in its own header (`nature.ts:26-27`: *"Sensitivities are an initial condition
and are expected to drift with experience. Nothing here is permanent."*) and so does
`db.ts:127` (*"Expected to drift."*) and so does ADR-0011's last consequence bullet. Nothing in
the tree drifts them.

### 1.3 Three seeded personalities are silently thrown away

`village.ts:236,242,248` use motivation keys that **do not exist**:

```ts
// ch_sera  (village.ts:236)
motivation: { WEALTH: 0.34, STATUS: 0.24, SECURITY: 0.24, POWER: 0.18 },
// ch_elara (village.ts:242)
motivation: { SECURITY: 0.32, WEALTH: 0.26, INTIMACY: 0.24, BELONGING: 0.18 },
// ch_nissa (village.ts:248)
motivation: { BELONGING: 0.3, INTIMACY: 0.28, WEALTH: 0.22, SECURITY: 0.2 },
```

`SECURITY` and `BELONGING` are not in `MOTIVATIONS` (`types.ts:177-188`) — the nine are
SURVIVAL, WEALTH, POWER, KIN, STATUS, FAITH, VENGEANCE, LEGACY, INTIMACY. `insertChar`
(`village.ts:413-424`) rebuilds the object key by key from the nine, so those weights are
dropped on the floor and replaced by `?? 0.05`. `CharSeed.motivation` is typed
`Partial<Record<Motivation, number>>` (`village.ts:188`), which would be a compile error — but
`package.json` has **no typecheck script and no `node_modules`**; Node type-strips and never
looks. Elara Finn was written as a woman driven by security and belonging; the row that
reaches the world has SURVIVAL 0.05.

Same bug in the newborn path, `src/world/tick.ts:764-765`, where nothing filters at all:

```ts
motivation: JSON.stringify({ BELONGING: 0.4, SECURITY: 0.35, KIN: 0.25 }),
needs:      JSON.stringify({ hunger: 0.2, belonging: 0.3, rest: 0.2 }),
```

Two of three motivations and one of three needs (`rest`) do not exist. A child born in this
world has `mot(c,'SURVIVAL') === 0` and `mot(c,'WEALTH') === 0` — every `?? 0` in `native.ts`
catches it and the child wants nothing. (0 pregnancies in my 45 days, so it is latent, not
observed.)

### 1.4 Needs: six declared, three functioning

`NEEDS = ['hunger','coin','safety','standing','belonging','intimacy']` (`types.ts:190`).
Across the 13 living inhabitants at day 45:

```
need hunger     min 0.11  med 0.30  max 0.61
need coin       min 0.00  med 0.00  max 0.96   (10 of 13 at exactly 0)
need safety     min 0.00  med 0.00  max 0.00   (13 of 13 at exactly 0)
need standing   min 0.00  med 0.58  max 1.00
need belonging  min 0.86  med 1.00  max 1.00   (11 of 13 pinned at 1.0)
need intimacy   min 1.00  med 1.00  max 1.00   (13 of 13 pinned at 1.0)
```

- `safety` is decremented by `driftNeeds` every phase (`native.ts:2647`) and raised by exactly
  one handler (`engine.ts:4144`, a protection act). It is a flat zero for everybody, for ever.
- `intimacy` rises 0.02/phase (`native.ts:2622`) and is reduced by **one** handler — the
  paid-company act at `engine.ts:4085` (`-0.6`). That act fired zero times in 45 days.
  So intimacy is a monotone counter that saturates at 1.0 on day ~13 and never moves again:
  a need that is maximally urgent for the entire population is the same as no need at all.
- `belonging` rises 0.035/phase and is reduced only by `comfort` (`engine.ts:4124`, `-0.25`).
  64 comforts across 45 days against 13 people x 180 phases of accrual.
- `standing` is not a need at all, it is a mirror: `n.standing = clamp01(1 - self.standing)`
  (`native.ts:2648`).

So of six declared needs, **hunger and coin drive behaviour, standing is a restatement of a
public number, and safety/belonging/intimacy are decoration.**

---

## 2. Where desire comes from

### 2.1 There is no stored want. Anywhere.

`goals` exists as a table (`db.ts:304-315`) with `urgency`, `secrecy`, `status` and
`created_tick`, and as a type (`types.ts:441-451`). It has **0 rows** after 45 days. There is
no `INSERT INTO goals`, no `SELECT ... FROM goals`, no `UPDATE goals` anywhere in `src/`,
`test/` or `scripts/` — I grepped for all three. The `goal:` prefix is registered in the engine's
id-counter table (`engine.ts:761`) and never used.

`Justification.goalId` (`types.ts:477`) is documented as *"the world holds direct references to
their goals, beliefs and memories"*. `decide()` hard-codes it (`native.ts:2496-2497`):

```ts
const justification: Justification = {
  goalId: null,
  beliefIds: [],
  ...
```

Measured: **4964 of 4964 intents have `"goalId":null` and `"beliefIds":[]`.** All 4964 are
`decidedBy: "utility"`.

`src/world/goals.ts` is a different thing entirely and its own header says so (`goals.ts:3-8`):
*"A GOAL IS A READING, NEVER A ROW. ... Delete this file and the world loses nothing."* It
derives 3 life goals per HTTP request from current state (pantry days, marriage bonds, coin vs
80, public deeds in the last 28 ticks, children). Its only caller is
`src/adapter/goals-route.ts:19` -> `GET /api/goals` (`server.ts:1530`), which resolves `me` from
a session. **Natives never call it.** It is a progress bar for a human player, not a want.

So: no inhabitant of this world holds an intention for one tick, let alone one day.
Every act is chosen fresh from a scored list and forgotten.

### 2.2 What actually happens instead: a per-tick argmax

`candidates(world, self)` (`native.ts:372`, ~2050 lines) builds a flat list of
`{type, params, score, driver, targetId}`. `decide()` (`native.ts:2487`) sorts by score, takes
`ranked[0]`, and returns null if the top score is <= 0. Every score is a hand-tuned polynomial
over: `need(self, X)` through `pressure(n) = n*n*1.8` (`native.ts:94`), `mot(self, X)`
(`native.ts:112`), `self.riskAversion`, `self.standing`, relationship dims, prices, distance,
and `damp(recentActs(...))` (`native.ts:164`) to stop spirals.

The list of drivers is at 50-odd sites; the taxonomy is `need:hunger`, `need:coin`,
`need:belonging`, `need:safety`, `motivation:{WEALTH,POWER,STATUS,KIN,FAITH,INTIMACY,VENGEANCE}`,
`obligation`, `errand:*`, `bond:*`, `fight`, `pride`, `election`, `feast`, `movement`, `idle`.
`driverTally` (`native.ts:2485`) accumulates them in memory for probe scripts only; its own
comment says *"nothing in the world reads it."* The driver is **not** written to the
justification, so the intents table cannot answer "why".

`native.ts` reads neither `nature` nor `sensitivities` — zero occurrences of either word in
2734 lines. The only routes from a disposition to a decision are:

1. `riskAversionFrom(sensitivities)` at creation -> the `risk_aversion` column -> 8 score terms.
2. `sensitivityScale` / `bondInertiaFrom` (`engine.ts:989,992`) -> how big a feeling delta lands.
3. `motivationTilt` (`nature.ts:91,108-183`) — applied at `server.ts:847` for a human or
   external arrival, and **not applied by the seed at all.** None of the 34 villagers ever
   received their nature's tilt.

That is the whole of it. A warm villager and a guarded villager, given the same coin, hunger
and relationships, choose the same act.

### 2.3 `driftMotivation` — the mechanism that erases personality

`native.ts:2578-2617`, called once a day. Its comment (`native.ts:2545-2577`) is a good idea:
a sated need stops motivating, a starving man thinks of nothing else. The implementation is
asymmetric by roughly ten to one:

```ts
if (reserve <= 0) {
  for (const k of Object.keys(m)) {
    if (k === 'SURVIVAL') continue;
    move(k, ['SURVIVAL'], (m[k] ?? 0) * 0.12);      // 12% of EACH, per day
  }
} else if (reserve >= 5) {
  move('SURVIVAL', ['STATUS', 'WEALTH', 'LEGACY'], RATE);   // RATE = 0.012 ABSOLUTE, per day
}
```

- Hungry day: takes **12% of every other motivation**, compounding.
- Fed day: returns **0.012 in absolute terms**, and only into three of the eight.
  KIN, FAITH, VENGEANCE, INTIMACY and POWER have **no path back at all** once drained.

Measured over my three worlds (mean across living inhabitants; max entropy for 9 axes = 2.197):

| | day 3 | day 10 | day 45 |
|---|---|---|---|
| alive | 34 | 34 | 13 |
| mean motivation entropy | **1.949** | 1.856 | **0.344** |
| mean SURVIVAL weight | 0.192 | 0.188 | **0.887** |
| mean `urgeToRise` "wants" term | 0.237 | 0.230 | **0.035** |

Mean vector at day 45: `SURVIVAL .887 · STATUS .033 · KIN .022 · POWER .018 · LEGACY .014 ·
INTIMACY .009 · FAITH .007 · VENGEANCE .007 · WEALTH .003`. Twelve of the thirteen survivors
have SURVIVAL >= 0.86 as their top motivation. The one exception is Dren Coll, who holds the
office of bailiff and eats.

**Motivation is not a personality in this world. It is a lagging indicator of the larder.**
Because it is the only input the ambition systems have, they switch themselves off with it:
`urgeToRise` (`caste.ts:247-266`) computes `wants = STATUS + 0.6*WEALTH`, which is ~0.035 for
the median survivor, and returns ~0 — so the entire caste ladder that `src/world/caste.ts` was
written to create (its 60-line header is the design rationale) never pulls on anybody after
about week two. Same for `urgeToKeepPeople` (`caste.ts:279`), the `motivation:FAITH`,
`motivation:LEGACY`, `motivation:VENGEANCE` and `motivation:POWER` candidate branches, and
`lifeGoalsOf`'s scoring (`goals.ts:80,125,143,167,202`).

### 2.4 Trace of one real decision

`int_00001`, tick 0, `ch_bela` (Bela Ruskin, bailiff, `ambitious`, seeded POWER .34 / STATUS .26
/ LEGACY .22 / WEALTH .18):

```json
{"goalId":null,"beliefIds":[],"causeEventIds":[],"memoryIds":[],"score":1.786,
 "alternatives":[{"type":"set_price","score":1.086},{"type":"move","score":0.982},
                 {"type":"move","score":0.504}],
 "decidedBy":"utility","externalReasonRefs":null}
```

She levies a 10.2% tax. The record keeps a number and three runners-up. It does not keep which
driver won, which need or motivation produced it, what she was trying to bring about, or
whether she is still trying to bring it about next tick. Forty-five days later her motivation is
SURVIVAL 0.837 and she has never held an ambition for two consecutive ticks.

**Nobody in this world holds a goal for more than one phase.** There is no object that could
outlive a tick.

---

## 3. Gap against the model

| Layer | Verdict | What is actually there / exactly what is thin |
|---|---|---|
| **Identity** — "Marie Vachova, 27, wife of a candidate for bailiff, a merchant's daughter" | **PARTIAL** | Name, gender, `age_years`, `office` (5 values), `tier`, `standing`, `place`, bonds, and skill-shifts (`skills` table, `src/world/skill.ts:157`) exist. What is missing is any *role* or *relation* the person can be named by: there is no "wife of", no "merchant's daughter", no trade you are called by. `tradeOf` (`skill.ts:136`) maps a building to a trade and `skills` accumulates shifts (my run: 26 people with `field`, top individual `Dov Alder / milling / 26 shifts`), so the raw material for "the village calls him the miller" exists and is never turned into an identity. The LLM dossier renders identity as one sentence: `"You are Hale Dorn, a man of 45, and you live in this village."` (`speech.ts:154`). |
| **Nature** — sociable, ambitious, romantic, vain, cannot stand being bored | **PARTIAL, and inert** | 6 cards x 7 sensitivities exists (`nature.ts:29-185`) and is well-designed on paper (ADR-0011, ADR-0004). But: only 6 distinct value-sets across 34 people; never drifts despite three separate comments saying it will; **read by exactly two lines of the engine** (`engine.ts:989,992`) and by zero lines of the decision engine; and reduced to a single bare word in the only place a person ever perceives it (`speech.ts:156`: `Your disposition: guarded.`). `HUMAN_EFFECTIVE`, `NATIVE_ONLY` and `natureOrNull` (`nature.ts:71,79,209`) have no callers anywhere, so even the honest labelling ADR-0011 promised is unwired. |
| **Values** — status 0.9, family 0.5, fidelity 0.4, wealth 0.8, justice 0.3, faith 0.4 | **ABSENT** | There is no values vector and no column that could hold one. `motivation` is the nearest thing and it is categorically different: a value is a standing commitment that survives circumstance and can be *violated at a cost*; `motivation` is re-weighted daily by the larder (§2.3) and nothing anywhere asks "did that act go against what this person believes in". There is no fidelity, no justice, no honour, no cruelty. |
| **Desires** — wants standing; wants her husband to win; does not want to be poor | **ABSENT as an object; PARTIAL as a score** | A want in this world is `mot(self,'STATUS') * 0.9 + ...` recomputed inside a candidate list every phase and discarded. It has no target, no duration, no progress, no status, and is never written down. The one table designed to hold it (`goals`, `db.ts:304`) has 0 rows and no code touching it. "Wants her husband to win" is unexpressible: there is no goal with `targetId` pointing at another person's outcome. `lifeGoalsOf` (`goals.ts:70`) is the shape of the right thing, computed for humans only, per HTTP request, and stored nowhere. |
| **Fears** — public humiliation, her husband losing, the affair coming out | **ABSENT** | `fear` exists as a relationship dimension (`types.ts:305`) — *fear of a person* — and `needs.safety` exists and is a flat zero for the whole population (§1.4). There is no representation of a feared *outcome*, nothing that makes an act less attractive because of what it might expose, and no place a fear could be stored. `lossAversion` (`nature.ts:33`) is the only fear-shaped number and it only scales how hard a bad feeling lands (`nature.ts:243`). |
| **Secrets** — she flirts with the smith | **ABSENT in practice** | Three fragments exist and none of them meet: `MEMORY_KINDS` contains `'SECRET'` (`types.ts:411`); `bonds.public_knowledge` (`types.ts:298`, `db.ts:291`) can mark a bond unobserved; `relationships.ts:1617,2161-2170` can emit `{kind:'secret', holders, about, reasonKey}` when a bond dissolves with a betrayal or enough regret, and `engine.ts:1365-1385` writes it as a SECRET memory to every holder. Measured over 45 days: **0 SECRET memories** (memory kinds present: RELATIONSHIP 417, AFFECTION 131, KNOWLEDGE 70, EVENT 60, TRAUMA 23, DEBT 14), **13 of 13 bonds `public_knowledge=1`**, `claims` table **0 rows**, and belief `source` is **`witnessed` for all 589 rows** — no `told`, no `rumor`, no `inferred`. Nothing is hidden because nothing is transmitted. `Goal.secrecy` (`types.ts:448`, `db.ts:310`) is the only field named for it and lives on a dead table. |
| **Boundaries** — never confesses publicly; at high trust she might hint | **ABSENT** | Every refusal in this world is mechanical, not characterological. My run's refusal ledger: `bond.block.skipped` x137, `bond.block.notEarned` x94, "The Mill lacks grain." x50, `bond.block.tooFast` x44, "Hale Dorn is not here." x42. These are ladder rules and physics, identical for every person. There is no per-character "will not / would only if". The nearest thing in the codebase is the design note at `village.ts:229-232` — *"A provider who cannot say no to a particular man for a reason of her own is a vending machine"* — which describes a mechanism that was never built. The LLM is told what not to say (`speech.ts:207-209`: never state a number, never claim an unremembered event) but nothing about what *this person* would not say. |

### 3.1 The specific failure against "an LLM must never invent the character"

The dossier at `speech.ts:145-200` is the only channel from world state into a model. It carries,
in order: name/gender/age (`:154`), office or property (`:141-144`), `nature` as one word
(`:156`), needs above threshold as prose (`:119-124`), the place (`:161`), relationship dims as
prose (`:127-138`), up to 5 memories about the listener (`:102-117`), the last 6 lines of the
exchange (`:177-186`), and up to 6 social beliefs (`:188-199`).

**Motivation is not in the dossier.** The nine floats that are the only representation of what
this person wants are never shown to the model. Neither are their sensitivities, their standing,
their caste, their skills, their life goals, or anything about their history that is not a
memory about the listener specifically. So the model is asked to speak as a person while being
told her disposition is "guarded" and that she is hungry — and everything else that would make
her *her* it has to invent. That is precisely the failure mode the design is written against.

---

## 4. Dead and duplicated in this layer

Verified against the current tree, not repeated from `docs/audit-unwired.md` (2026-08-28).

**Dead — written and never read**

| Thing | Where | Status |
|---|---|---|
| `goals` table | `db.ts:304-315` | 0 writers, 0 readers, 0 rows. Audit item #13 — **still true.** |
| `Goal` type + `Goal.secrecy`, `.urgency`, `.status` | `types.ts:441-451` | never constructed |
| `Justification.goalId`, `.beliefIds` | `types.ts:478-479` | hard-coded `null` / `[]` at `native.ts:2496-2497`; 4964/4964 intents |
| `HUMAN_EFFECTIVE` | `nature.ts:71` | no callers in `src/`, `test/`, `public/`, `scripts/` — **still true** |
| `NATIVE_ONLY` | `nature.ts:79` | same |
| `natureOrNull` | `nature.ts:209` | same |
| `nature.motivationTilt` | `nature.ts:91` | one caller, `server.ts:847` (onboarding). **The seed never applies it**, so no villager has one |
| `purposesAt` | `purposes.ts:332` | no callers. Audit #11 — **still true** |
| `retirePurpose` | `purposes.ts:391` | no callers. **Still true** |
| `purposesOf` | `purposes.ts:326` | callers: `test/author.test.ts:269` only. Audit #11 partially resolved — `allPurposes` and `definePurpose` are now wired to `adapter/author.ts:435,370`, so the table has an author-facing read path; **nothing in the simulation or the player's affordance list reads it.** 19 rows, still invisible to every inhabitant |
| `SECURITY` / `BELONGING` motivations | `village.ts:236,242,248`, `tick.ts:764` | written, then discarded by the 9-key rebuild at `village.ts:413-424`, or (in `tick.ts`) written raw and read as 0 everywhere |
| `needs.rest` | `tick.ts:765` | not in `NEEDS`; a newborn's third need is unreadable |
| `needs.safety` | `types.ts:190` | column lives, value is 0 for 13/13 |
| `needs.intimacy` | `types.ts:190` | only decrementer is `engine.ts:4085`, which fired 0 times; pinned at 1.0 for 13/13 |
| `driverTally` | `native.ts:2485` | in-memory, probe-only by its own admission; the driver never reaches the intents table |
| `attractedTo` on minors | `village.ts:467` | every minor is assigned strictly heterosexual by index parity; the field is real but the seed makes it constant |

**Duplicated — computed twice, two answers**

1. **What caste somebody is.** `casteOf` (`caste.ts:203-207`) returns
   `min(ceilingFromCoin(coin), standingFor(db,id) + 1)` — money is a ceiling, property and
   company are the floor, which is the entire 60-line rationale in that file's header. But
   `casteCensus` (`caste.ts:290-300`), the function the administration screen renders
   (`adapter/admin.ts:245`), uses `ceilingFromCoin(coin)` alone and ignores standing entirely.
   The census therefore shows a different village from the one every inhabitant lives in — a
   rich man with no property is a "freeholder" in the census and a "cottager" to the ladder.
2. **How a person feels about whoever they are talking to.** The `feeling[]` prose block is
   written twice: `speech.ts:127-138` and `voice.ts:874-882`. They have drifted — the voice copy
   omits the `rivalry > 0.4` line and the `they are your {bond}` line, so an inner-monologue
   line is generated from a strictly poorer picture of the same relationship than a spoken line
   is, for no stated reason.
3. **Life goals vs candidate scoring.** `goals.ts:70-217` re-derives "what this person wants
   this year" from motivation weights with its own thresholds (`PANTRY_TARGET = 14`,
   `WORKSHOP_COST = 80`, `DEED_TARGET = 5`), entirely disjoint from the ~50 driver terms in
   `native.ts` that decide what the same person actually does. A human player is shown one
   model of their wants and the world runs on another. `goals.ts:53-61` even re-declares the
   courting-rung event names because `relationships.ts`'s `EVENT_TYPE_RUNG` is not exported —
   a third copy of the same fact.

---

## 5. What a secret would need

The smallest honest secret uses tables that already exist and adds one column.

**Storage — no new table.** A secret is a `proposition` that a `belief` exists about for a
strict subset of the village.

- `propositions` (`db.ts:189`) already carries `(kind, subject, object)` and already declares the
  kinds a secret would be about: `unfaithful`, `courting`, `stole`, `took_bribe`, `skimmed`,
  `lied_to`, `owes` (`types.ts:339-360`). In my run `stole` (23), `skimmed` (12) and `works_for`
  (20) rows already exist and nobody keeps quiet about any of them.
- `truth` (`db.ts:199`, 90 rows) already holds what is actually the case.
- `beliefs` (`db.ts:206`) already holds *who knows it*, with `source` in `{witnessed, told,
  inferred, rumor, seeded}` and a `source_character_id`. The subset of characters holding a
  belief about a proposition **is** the set of people in on it. No new structure required.
- `memories.kind = 'SECRET'` (`types.ts:411`) already exists as the private, salient copy the
  holder carries, and `engine.ts:1365-1385` already knows how to write one to a list of holders.
- `bonds.public_knowledge` (`db.ts:291`) already models the secret *relationship*.

**The one thing missing: a column on `propositions`.**

```sql
ALTER TABLE propositions ADD COLUMN damage REAL NOT NULL DEFAULT 0;
```

`damage` = what it costs the subject if the village learns it, 0..1. Without this a secret is
indistinguishable from a fact nobody happens to have mentioned, and no scoring term can prefer
concealment. Optionally a second column, `subject_knows INTEGER`, so "she does not know her
husband knows" is expressible.

**What would consume it — four sites, all of which already exist:**

1. **Concealment in the candidate list** (`native.ts:372`). One new term: for each proposition
   where `subject = self` and `damage > 0` and someone else holds a belief about it, a
   `motivation:` — really a *fear* — driver that scores `bribe`, `gift`, `threaten` and `move`
   toward the holder, damped by `recentActs`. This is the first thing in the whole file that
   would make a person act to prevent an outcome rather than to satisfy a gauge.
2. **Leverage in the same list.** For each proposition where `subject != self`, `damage > 0` and
   *self* holds the belief: a term on `threaten`/`bribe`/`speak` toward the subject. Blackmail
   costs nothing new to build; the acts are already in the grammar.
3. **Disclosure gating in the dossier** (`speech.ts:188-199`). `socialKnowledge` already filters
   what the speaker believes into prose. Gate any proposition with `damage > 0` on
   `rel.dims.trust` and `rel.dims.familiarity` — below a threshold it is simply absent from the
   prompt, at high trust it is present with a hedge. That is the owner's "at high trust she
   might hint", implemented as an input filter rather than an instruction, which is the only way
   it can be reliable.
4. **Exposure as a real event.** `publish(world, kind, subject, ...)` already exists
   (`engine.ts:1390`) and is already the path `infidelity` takes when `c.known`. Exposure sets
   the belief on witnesses, emits a public event, and moves `standing` by `-damage`. `crimes`
   and `suspicions` (`db.ts:263,281`, 34 and 147 rows in my run) show the machinery for
   partial, contested knowledge already runs.

**The prerequisite, and it is the real blocker.** All 589 beliefs in my 45-day world have
`source = 'witnessed'`; `claims` has 0 rows. Nothing is ever *told*. A secret in a world where
information does not travel is just a private variable. The secrets mechanism is cheap; the
transmission it depends on is what has to work first. (That is another agent's slice, but this
layer cannot be finished without it.)

**Smallest seedable demonstration**, to prove the loop before building the scoring: give one
seeded character a `propositions` row (`kind='courting'`, subject=her, object=the smith) with
`damage = 0.7`, `truth` = 1, a `bonds` row with `public_knowledge = 0`, and `beliefs` rows for
her, the smith and one witness. Then check that the dossier withholds it from a stranger,
offers it at high trust, and that `publish` on exposure costs her standing. Every table in that
sentence exists today.

---

## Summary

```
IDENTITY    PARTIAL  - name/age/gender/office/tier/bonds/skills exist; no role, no relation,
                       no trade you are called by. Dossier identity is one sentence,
                       speech.ts:154.
NATURE      PARTIAL  - 6 cards, 7 sensitivities, well designed (ADR-0011); 6 distinct value-sets
                       across 34 people, never drifts (no UPDATE exists), read by 2 lines of
                       engine.ts and 0 lines of native.ts. Three exports unwired (nature.ts:71,79,209).
VALUES      ABSENT   - no column, no vector, no notion of an act going against a commitment.
DESIRES     ABSENT   - goals table 0 rows / 0 writers / 0 readers (db.ts:304); 4964 of 4964
                       intents carry goalId:null. A want is an argmax term, not an object.
FEARS       ABSENT   - needs.safety is 0.00 for 13 of 13; no feared outcome is representable.
SECRETS     ABSENT   - 0 SECRET memories, 13/13 bonds public, 589/589 beliefs 'witnessed',
                       claims 0 rows. Fragments exist and never meet.
BOUNDARIES  ABSENT   - every refusal is a ladder rule or physics, identical for all 34 people.

THREE BIGGEST GAPS
 1. driftMotivation (native.ts:2578) is asymmetric ~10:1 and erases personality: mean motivation
    entropy 1.949 (d3) -> 0.344 (d45), mean SURVIVAL 0.19 -> 0.89. It switches off the caste
    ladder, ambition, faith, kin and vengeance with it. Personality is a hunger gauge.
 2. Nothing holds a want for even one tick. The goals table is empty and untouched; the
    justification's goalId is hard-coded null, so the causal graph can never answer "toward what".
 3. The LLM is never told what the character wants. motivation, sensitivities, standing, caste
    and skills are all absent from buildDossier (speech.ts:145) - exactly the invention the
    design forbids.

BUILD FIRST: make a want an object. Write to the goals table that already exists - one row per
person, motivation + kind + targetId + urgency + status, created by a daily planner and closed
or abandoned by the world - and set justification.goalId to it in decide() (native.ts:2496).
That single change gives desires duration, gives the causal graph an intention to point at,
gives the dossier something true to say about what this person is after, and gives fears,
secrets and boundaries an object to attach to. Fix driftMotivation's asymmetry in the same
change or the goals will all read "find food".
```
