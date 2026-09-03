# Social causality — the canonical architecture

**Actor:** Claude Code (`actor_type: claude`) · **Source:** claude · **Project:** Living Village / World
**Date:** 2026-09-01 · **Status:** canonical — this is the layer above the six station reports and
the synthesis; where they disagree with this document, this document was re-measured against the
tree on 2026-09-01 and wins. The decision it records is ADR-0016.

---

## 1. What this project is

**Living Village is a social-causality simulation, not a quest system** (ADR-0016). There is no
content to consume. There is one deterministic world in SQLite, thirty-odd minds living in it under
the same physics as the player, and the game is what information does as it moves between them. A
quest system asks "what has the designer prepared"; this system asks "what does Václav believe, who
told him, and what will he do about it". Everything below serves that one question.

The canonical loop, every station of it engine-side:

```
CHARACTER → DESIRE → ACTION → WITNESS → CLAIM → BELIEF → RELATIONSHIP
    → REACTION → CONSEQUENCE → MEMORY → DESIRE …
```

Calling it a simulation rather than a quest system has consequences. Nothing is authored: a scandal
exists because someone was somewhere, someone else saw it, and a third person repeated it — never
because a script placed it. Nothing is player-shaped: the villagers must be able to do to each other
everything the player can do to them, or the mechanic is a prop. And the LLM is a voice, not a mind
and not a world: it dresses events in words after they have resolved, and it never decides what
happened.

### The measurement that defines the problem

`justification.goalId` is **null in 100 % of intents** — 7,187 of 7,187 in `data/long.sqlite`
(re-measured 2026-09-01; hard-coded at `src/agent/native.ts:2497` and `:2685`). The `goals` table
(`src/core/db.ts:304`) has zero writers, zero readers, zero rows.

Sixty-three verbs, 926 relationship pairs, thousands of events — and no character has ever done
anything *in order to get something*. Every act is a per-tick argmax with no object that outlives
the tick. This is why a world this mechanically rich can feel inert: things happen, but nobody is
*up to* anything, so nothing that happens today changes what anyone wants tomorrow. The principal
architectural gap is therefore MEMORY → DESIRE — the loop's return edge — and secondarily CLAIM,
the edge by which information gets a life of its own. Both are named in ADR-0016; the slice in §6
exists to close them.

---

## 2. The invariants

Numbered, each with the code that enforces it and what would violate it. The ADRs in
`docs/adr/` carry the full arguments; they are cited, not restated.

**I-1. World owns reality; agents own experience.** (ADR-0002) `truth` holds what is so; `beliefs`
holds what each mind thinks is so; they are separate tables and only `src/agent/beliefs.ts`
(`sawThat`, `heardThat`, `publish`) writes the second from the first. Cognition
(`src/agent/native.ts`) and perception (`src/world/perception.ts`) read beliefs, never truth.
Violated by: any agent-side `SELECT` against `truth`, `inventory`, or another world table on a
mind's behalf — including on the player's behalf.

**I-2. The LLM never authors world truth.** All live model calls (`src/agent/voice.ts`,
`src/agent/speech.ts`) fire *after* an act has resolved deterministically; the model is asked how it
sounded, never what happened. Output is validated (`placeLineIsSound`, `breaksCharacter`, no-number
rules) and mostly lives in a session cache. Violated by: a model call whose output becomes a row the
world later treats as fact — which is exactly what the dormant Qwen verbs do (§4) — or a model
proposing affordances, intents, or world objects.

**I-3. Claims ≠ beliefs ≠ facts.** A fact is a `truth` row. A belief is one mind's weighted copy
(`beliefs` + `propositions`). A claim is *somebody's assertion* — the `claims` table and
`messages.claim_id`, so that "Josef says X" is a different object from "X". The three stores exist
(ADR-0002); today `claims` has zero rows (§3, station 5), so the invariant holds structurally and
is unexercised. Violated by: writing a heard thing straight into `beliefs` with no record of who
asserted it — which is what `heardThat` currently does, tolerably only while all speech is honest.

**I-4. NPC and player obey the same world mechanics and the same closed action grammar.**
(ADR-0006, ADR-0007) One verb list — `ACTIONS` in `src/world/grammar.ts`, 63 verbs — one
`/api/act`, one `execute` with server-side preconditions, for every kind of mind.
`availableActions` is disclosure, not permission. Violated by: any player-only channel — and note
the standing soft violation: `gossip`, `promise`, `invite`, `accuse`, `threaten`, `teach` have no
native candidate generator, so they are grammar the village cannot speak. A verb without a native
generator is a rule the world cannot mean; every new verb ships with its generator or does not ship
(§7).

**I-5. Attention is physics.** (ADR-0003) Witnessing is `charactersAt(place)` at the moment of the
event — `publish` in `src/world/engine.ts` — never a broadcast. Violated by: publishing to anything
that is not a place (the pre-2026-09-01 infidelity bug was exactly this) or letting any mind learn a
fact it was not present for, other than by being told.

**I-6. Causality is written at commit time; history is never deleted.** (ADR-0001, ADR-0005)
`causal_edges` are written when the effect is, by the code that knows the cause; `/api/why` replays
them. Wrong rows are superseded, not removed. Violated by: reconstructing "why" after the fact, or
any `DELETE` on `events`, `memories`, `bonds`.

**I-7. Consent is asked, never computed, for any mind the world does not model.** (ADR-0006;
constitution §VII; `consentFor` in `src/world/engine.ts`) A native's willingness is arithmetic over
feeling; a human's or external mind's is a question, and the intimacy ladder does not advance until
it is answered. Violated by: any accumulated-feeling path that crosses a rung for a non-native.

**I-8. Core in English, interface localised.** (ADR-0010) Identifiers, events, keys, this document:
English. Only rendered player text is Czech (or another locale). Violated by: a Czech string in an
event payload or a locale-dependent id.

Also in force and load-bearing, cited without gloss: nature is public and a disposition, not a
class (ADR-0004, ADR-0011); authority is server-side (ADR-0007); prices live in a band (ADR-0008);
accounts live outside the world and outlive it (ADR-0009, ADR-0014); pictures never block the world
(ADR-0012); travel costs belong to the road (ADR-0013); acts resolve at once (ADR-0015).

---

## 3. The ten stations

Verdicts first, for the thirty-second read:

| # | Station | Verdict |
|---|---------|---------|
| 1 | CHARACTER | **THIN** |
| 2 | DESIRE | **ABSENT** |
| 3 | ACTION | **WORKS** |
| 4 | WITNESS | **WORKS** |
| 5 | CLAIM | **ABSENT** |
| 6 | BELIEF | **THIN** |
| 7 | RELATIONSHIP | **THIN** |
| 8 | REACTION | **THIN** |
| 9 | CONSEQUENCE | **THIN** |
| 10 | MEMORY → DESIRE | **BROKEN** |

The pattern: the *engine* half (3, 4, and the write machinery under 7) works; the *social* half is
finished parts with the wires between them missing. Almost every gap below is a wiring gap, not a
design gap.

### 3.1 CHARACTER — THIN
Who someone is. Carried by `characters` (`mind`, `nature`, `sensitivities` columns),
`src/core/nature.ts`, and the seed in `src/seed/village.ts`.
**Measurement:** `src/agent/native.ts` contains **zero** reads of `nature` or `sensitivities` —
temperament changes no decision — and `driftMotivation` (`native.ts:2578`) drains ~12 % of every
non-survival motivation per hungry day while returning almost nothing on fed days, so by week two
nearly everyone is SURVIVAL ≈ 0.9. Personality exists in data and is erased in behaviour. No
values, fears, secrets, or boundaries exist anywhere.

### 3.2 DESIRE — ABSENT
What someone wants beyond this tick. Meant to be carried by `goals` (`src/core/db.ts:304`).
**Measurement:** §1 above — the null `goalId`, 7,187/7,187; `goals` has no writer and no reader. A
want is currently an argmax term with no duration, no target, no object.

### 3.3 ACTION — WORKS
The closed grammar. `src/world/grammar.ts` (63 verbs), `execute` in `src/world/engine.ts`,
candidates in `src/agent/native.ts`.
**Measurement:** ~4,300 accepted acts in a 45-day run at ~86 % acceptance. Caveat: native
candidate generators cover only ~28 of the 63 verbs; the social verbs listed under I-4 are
player-only in practice.

### 3.4 WITNESS — WORKS
Facts land only on those present. `publish` / `sawThat` (`src/world/engine.ts`,
`src/agent/beliefs.ts`), perception in `src/world/perception.ts`.
**Measurement:** a `works_for` fact is held by 2–16 of 34 people, and belief rows measurably
disagree with truth (23 in one run) — the constraint is real, information is genuinely scarce.
Strengthened 2026-09-01: a known infidelity now publishes to the place the event happened
(`applyConsequences`, `engine.ts`) instead of `charactersAt(<an event id>)` — an empty room, every
time. One remaining leak: `isUnwitnessed` retreats are blanked at the screen (`perception.ts`) but
not at `publish`.

### 3.5 CLAIM — ABSENT
Somebody's assertion as an object. Carried by `claims` and `messages.claim_id` — schema only.
**Measurement:** no `INSERT INTO claims` anywhere in `src/`; every `messages` insert hard-codes
`claim_id = NULL` (including `speakBack`'s, `src/adapter/server.ts:~1431`); `data/long.sqlite` has
0 claims rows. The `gossip` handler in `engine.ts` is finished and probe-proven — it wrote the
first `told` belief this codebase ever produced — but `native.ts` never proposes `gossip`, so it
has never fired in a native run. The 2026-09-01 fix also repaired the `gossip` consequence case:
`about` is an `[ID, ID]` pair and was being collapsed by `String()` into the subject
`"ch_hale,ch_dren"` — a person who does not exist; it now passes subject and object apart.

### 3.6 BELIEF — THIN
One mind's copy of a fact. `beliefs` + `propositions`, `src/agent/beliefs.ts`.
**Measurement:** in `data/long.sqlite` every belief — 363 of 363 — has `source = 'witnessed'`;
`told`, `inferred`, `rumor` have never occurred in a native run. `heardThat` copies value and
confidence verbatim (no distortion, and a `>=` guard makes corroboration impossible). Only
`has_stock` beliefs ever change a decision; social beliefs are write-only. Fixed 2026-09-01:
`unfaithful` is now on `socialKnowledge`'s kind whitelist (`beliefs.ts:324`), so the fact the
design is named after can finally reach a conversation; `courting` was already on the list — the
report claiming otherwise is wrong.

### 3.7 RELATIONSHIP — THIN
The eight-dimension vector (§5). `src/world/relationships.ts`, `relationships.dims`.
**Measurement:** the write machinery is complete and well-tuned, but at tick 231 of
`data/long.sqlite` five of eight dimensions are near-dead in behaviour (numbers in §5). The
drought is upstream: the acts that write them almost never fire.

### 3.8 REACTION — THIN
Feeling and answering what was done to you. `react()` + `feelingDelta` (26 stimuli,
`relationships.ts:347–549`), `reactiveIntent` (`native.ts:2682`).
**Measurement:** `reactiveIntent` answers only `threaten`/`accuse`/`steal` — none of which fired
in a 60-day run — and a belief *arriving* triggers no feeling at all: learning your spouse is
unfaithful moves nothing.

### 3.9 CONSEQUENCE — THIN
The world answering back. Votes (`native.ts:1541`), standing, wages, debt, the promise machinery.
**Measurement:** votes are genuinely scored from trust/affection/fear/standing — the lane exists —
but a promise has no due time, no check, and no cost (the handler writes an event and one memory
row that nothing reads); `Invited` is a dead constant in `perception.ts`; `leverageOver` is
imported by no `src/` file; 27 election candidates performed zero campaigning acts.

### 3.10 MEMORY → DESIRE — BROKEN
The return edge. `recallAbout` (`native.ts:2433`), `memories`.
**Measurement:** `recallAbout` is called at `native.ts:2495` **after** `ranked[0]` is chosen —
memory decorates a decision it did not influence. No memory of any kind ever moves a score. The
loop does not close; the world has events but no consequences-of-remembering, which is the precise
sense in which it is not yet a simulation of a society.

---

## 4. The epistemic boundary of the LLM

Three lanes cross the boundary. What matters about each is where its output lands.

**Lane 1 — ambient voice** (`src/agent/voice.ts`: `voiceAct`, `voicePlace`, `voiceFelt`,
`voiceBargain`, `voiceRumour`). Fires after an event resolves. Input is a facts object with numbers
stripped (`stockWord`, "cheap/fair/steep", company as a word); `voiceRumour` gets the claim as a
fixed pre-rendered sentence it may hedge but not alter. Output is validated (`placeLineIsSound`
rejects digits, absent goods, absent names) and stored **only in the in-memory voice cache** —
session lifetime, never re-enters world state. Every lane falls back to deterministic templates
(`voice-strings.ts`) when no model answers. **Safe.**

**Lane 2 — player conversation** (`src/agent/speech.ts`: `speakBack`, via `buildDossier`). Fires
when the player speaks; urgency `now`, so it rides the paid Anthropic path. The dossier carries
identity, disposition, needs as binary flags ("you are hungry and it is on your mind"), top
memories about the listener, the last exchange, and `knows` — `socialKnowledge` beliefs above 0.5
confidence rendered as sentences. **The reply persists**: `server.ts:~1431` inserts it into
`messages` and emits a `Said` event. Model words are already durable world record — acceptable,
because words are only ever presented as words (a `messages` row is "she said this", not "this is
so"), but it sets the real stakes: a model told a 0.55-confidence rumour as flat fact will write
confident slander into the permanent conversation record in the character's own voice. Two known
dossier defects: needs thresholds read as facts (the "screaming stomach" on `food_days = 3`
incident), and `knows` entries carry no hedge below high confidence.

**Lane 3 — the dormant Qwen verbs** (`src/llm/qwen.ts`: `breatheIntoSpeech`, `spinARumour`,
`chronicleProse`; dead while `QWEN_BASE_URL` is unset). This is where the boundary would break.
`breatheIntoSpeech` **rewrites `messages.text`** in place; `spinARumour` **inserts `rumours`
rows** — in both cases model output becomes the durable historical record with only name/number
guards, no check against the speaker's actual beliefs or memories. That is a model authoring facts
(I-2). The rule is plain: **`QWEN_BASE_URL` stays unset** until each verb fact-checks its output
against the speaker's belief and memory rows, and the rumour system is built as engine mechanics
(§6, steps 1/3/4), not as `spinARumour`.

Summary of the boundary today: the model is downstream of every fact, its ambient output is
ephemeral, its one persistent output is quoted speech — and the only unsafe code in the repo is
switched off by a missing environment variable. Keep it that way.

---

## 5. The relationship model

Eight dimensions per directed pair, in `relationships.dims` (JSON), written solely through
`applyFeeling` / `feelingDelta` in `src/world/relationships.ts`:

| Dimension | Range | Meaning |
|---|---|---|
| `trust` | −1…1 | willingness to rely on them |
| `affection` | −1…1 | warmth, fondness |
| `respect` | −1…1 | regard for competence and standing |
| `fear` | 0…1 | intimidation by them |
| `obligation` | −1…1 | debt or duty owed |
| `rivalry` | −1…1 | competition, opposition |
| `desire` | 0…1 | romantic / physical attraction |
| `familiarity` | 0…1 | how well-known they are |

The measured truth (`data/long.sqlite`, tick 231, 926 pairs, re-measured 2026-09-01) — share of
pairs where the dimension is nonzero at all, then count of pairs where it exceeds |0.2|:

| | familiarity | affection | trust | respect | fear | obligation | rivalry | desire |
|---|---|---|---|---|---|---|---|---|
| nonzero | 100 % | 95.0 % | 84.7 % | 84.3 % | 10.9 % | 1.8 % | 0.4 % | 0.3 % |
| past \|0.2\| | 757 | 2 | 131 | 66 | 7 | 4 | 2 | 2 |

The village lives on familiarity plus weak trust. Fear, obligation, rivalry, and desire barely
exist in anyone's life, and even near-universal affection is almost entirely noise-level. **The
vector is not missing; its life is.** The stimuli that would write the dead dimensions — threat,
betrayal, debt, courting — almost never fire, because the stations upstream (DESIRE, CLAIM,
REACTION) do not produce them. The corollary in §7: do not widen the vector; feed it.

---

## 6. The vertical slice, steps 1–7

> **Superseded in part, 2026-09-01 evening.** Steps 1, 2, 3, 4 and 5 shipped the same day and the
> acceptance test below now passes. What comes next is **§6a**, not step 6 — the order changed
> because passing the test exposed a different bottleneck than the one this section assumed.
> Steps 6 and 7 stand, further down the queue.

The acceptance test, in the owner's terms: **did information arise that person A did not witness,
did B pass it to C, did C believe it differently from B, and did C's behaviour then change because
of it?** Concretely: Marie invites the player to the inn; Josef sees them; Josef tells Václav;
Václav's trust falls; the fall swings his vote. Nobody authors any of it.

**Answered yes on 2026-09-01**, measured on seeds 777 and 20260827: 44 `Gossiped` events from 20
tellers, 35–44 `claims` rows, 13–18 beliefs sourced `told`, one proposition held by six villagers
at credences from 0.036 to 0.75, and three `WorkRefused (ill_repute)` — Mara Teln turning two men
away from the only bakery in the village over things she was told. Hale Dorn holds trust −0.053,
affection −0.038 and rivalry +0.018 against Pell Ordo with `interactions: 0`: they have never met,
and everything he has against the man is a sentence somebody said to him in a square.

**Steps 1–6 are deterministic engine work — no LLM call sites, no marginal cost, runs headless.**
Rumour and event text render from templates; the trust fall and the election swing are arithmetic.
The test passes after step 6. Each step ships on its own.

**Step 1 — Give the village a mouth (S).** A `gossip` candidate generator in `native.ts`
`candidates()`, scored from the teller's `curiosity`/`socialOpenness` sensitivities and their
rivalry/affection toward the subject. ~15 new lines; the handler, `heardThat`, the `Gossiped`
event, `voiceRumour` and its templates are finished and probe-proven. Builds on: the 2026-09-01
whitelist and `about`-pair fixes, already in. Unlocks: CLAIM goes live, `told` beliefs exist,
secrets and reputation acquire a transmission medium — and it is the first read of `sensitivities`
by cognition ever. Build this first.

**Step 2 — Stop erasing personality (S).** Fix `driftMotivation`'s asymmetry (recovery spread
across all axes) and make the starvation reserve count convertible stores. ~10 lines of tuning.
Unlocks: Marie stays restless and ambitious past week two; every `motivation:*` candidate branch
switches back on. Do it the same evening as step 1.

**Step 3 — Rumour distorts and dies of distance (S).** In `heardThat`: multiply credence by the
speaker's confidence (already passed in and discarded), harden the value as credence falls, add a
`hops` column to `beliefs`, relax `>=` to `>` so corroboration accumulates. One column, ~10 lines.
Unlocks: information distorts as it travels instead of propagating losslessly.

**Step 4 — A claim is someone's assertion (S).** The `gossip` handler inserts a `claims` row
before `heardThat`; the message-insert sites stamp `claim_id`. ~10 lines; table, type, and read
seam have existed since ADR-0002. Unlocks: attribution ("*Josef says*…") and, later, a possible
writer for `claims.deceptive`.

**Step 5 — Beliefs must cost something (S/M).** When a belief of kind `unfaithful`/`courting`
lands about someone the holder is bonded to, apply the existing `betrayed` stimulus scaled by
confidence; wire `suspicionAgainst` and `stole`/`skimmed` beliefs into `hire`/`lend` scoring.
~20 lines plus score terms. Unlocks: stations 7–9 for information. The vote already reads
trust/affection, so Václav's fallen trust swings his vote with no further code — the election tilt
is automatic.

**Step 6 — The future gets a row (M).** An `invite` verb; first writer and reader of `goals`
(a `social_commitment` row per party on acceptance, with `due_tick` and `place_id`);
a `commitmentsFallDue` sweep in `tick.ts` emitting `CommitmentKept`/`CommitmentBroken` with local
visibility and the already-tuned `promiseKept`/`promiseBroken` deltas; a native `invite`
generator; and `justification.goalId` set to the commitment row when acting on it — **the first
non-null goalId in the project's history**. ~130 new lines; delivery, witnessing, and the reproach
channel exist. Unlocks: DESIRE stops being ABSENT, a want outlives a tick, and the acceptance test
runs end to end through all ten stations.

**Step 7 — The surface tells the truth about all of it (M).** After the engine works: per-target
affordances (`availableActionsToward`, generalising the `nextRung` pattern — which since
2026-09-01 returns the rung it `considered` and shows a merely-waiting rung greyed with its
reason); consequence hints as warnings, not disabled buttons; and the dossier learns who it is
talking to (listener identity, the speaker's top motivation and active goal, hedges on
low-confidence `knows` entries). Mostly additive; changes prompt *content* only — zero new LLM
call sites.

Effort ladder: S, S, S, S, S/M, M, M — seven working evenings to a passing acceptance test, each
evening shippable.

---

## 6a. The path from here — revised 2026-09-01, after step 5

Decided by the owner on the evening step 5 landed, and it reorders §6. The reasoning, in his
words: *this is a real breakthrough, not a cosmetic change — the first proof that information in
the world changes a character's decision without that character having witnessed the event.* And
the sentence he took as the heart of it:

> Mara Teln would have given Ruen work as her single best move; with the belief, hiring him is the
> very last of forty options.

It matters that the effect is **proportional to credence**, not a switch. A rumour at 0.145 does
not make a man an outcast; it moves his chances a little. That is how a social simulation is
supposed to behave, and it is why 49 belief-citing intents across five seeds is evidence of a
mechanism rather than an `if` glued to one scenario.

It matters equally that a false belief works without a `truth` row. The engine can now say *Ivo
believes it* without saying *it is true* — invariant I-3 holding in three rows rather than in
prose. On that base a model may later lie, dramatise or be mistaken without contaminating world
truth.

**What NOT to do next: no more social mechanisms.** No new crime kinds, no richer reputation, no
further sorts of gossip, no political systems. The world can already decide correctly and cannot
yet explain itself; adding more of what it does well makes that worse, not better.

### The order

1. **Close the causal trace — `/api/why` through belief → claim → source.**
   This is the largest debt step 5 left. `beliefIds` is finally written and **nothing reads it
   back**, so the engine decides correctly and the game still cannot tell a player *"Hale would
   not hire you because Sela told him you had been skimming the café."* The chain already exists
   in data: `WorkRefused` → intent → `beliefIds` → belief → `source_character_id` → claim →
   the witnessing event. Walk it. The player never sees `0.7453`; the interface says *"he seems to
   believe it, rather."* This is what turns a hidden simulator into a legible game.
2. **Suspicion must decay, and be capable of forgiveness.** Step 5 built an effective social
   weapon with one dangerous property: **it never goes away.** Over hundreds of days that makes a
   society of permanent enemies. Not one linear decay but four kinds:
   - *rumour suspicion* — fades fastest without corroboration
   - *witnessed suspicion* — fades slowly
   - *conviction / proven wrongdoing* — may last a very long time
   - *resolved or disproven claim* — falls sharply, **and turns on whoever spread it**
   That last case is where the next emergent story lives. Sela lies about Pell; Hale believes her;
   Hale refuses Pell work; later Hale learns she lied. What should follow is not merely
   `suspicion(Pell) → 0` but `trust(Hale→Sela) ↓`, `respect(Hale→Sela) ↓`, `rivalry(Hale→Sela) ↑`
   and a partial repair of `affection(Hale→Pell)`. Social drama out of the correction of a wrong
   belief.
3. **Wire bare suspicion into the causal graph** via the `crime_id` the `suspicions` row already
   carries. Today a hiring killed by suspicion alone records `beliefIds: []` and leaves no trace
   in `causeEventIds` either, so step 1 above cannot explain it.
4. **BELIEF → GOAL — make `goalId` live.** A belief now changes the score of options the world
   happened to offer. The next qualitative jump is a belief that **creates an option that did not
   exist**: Marie hears *"your husband was seen with Anna"* and the world writes
   `goal { type: verify_infidelity, subject: husband, about: Anna, urgency: 0.72, caused_by:
   belief prop_x }` — out of which come `ask_about Anna`, `seek husband`, `gossip with a friend`,
   `confront husband`, `observe Anna`, `invite confidante`. This is the last missing arrow the
   survey found broken.
5. **Commitments, `invite`, and goals with a due time** — §6 step 6, unchanged, but after the
   above.
6. **Only then more social content.**

### The standing measure

From now on, one number is tracked over time:

> **How many decisions were causally changed by information the actor did not witness themselves?**

Baseline, 2026-09-01: **49 of 5170 intents on seed 777 — 0.95 %.**

The target is not 50 %; that would be a village of nothing but gossip. Somewhere around **1–5 % of
real decisions** moved by socially transmitted information — with some of those decisions
generating further claims and goals — is where the world starts to feel alive.

None of steps 1–4 needs a model. The simulator produces
`WorkRefused(ill_repute) because belief prop_00026 from Sela`; the model turns it into *"Sorry —
after what I've heard about you, I don't want you in my field."* That is the correct division of
labour between the two, and it is the division ADR-0016's invariant I-2 exists to protect.

---

## 7. What we deliberately do not build

- **Quests, scripted plot, a dramaturg.** A prepared situation is a fact nobody caused; it breaks
  I-5 and I-6 at once and turns the simulation back into content. Drama is emergent or it is not
  here.
- **Any player privilege the inhabitants lack.** No player-only rumour journal, planner, or
  insight panel; nothing reads `truth` on the player's behalf — he learns by standing somewhere,
  like everyone (I-1, I-4). The cautionary tale is already in the tree: `promise` is a verb only
  the player can reach, and `Promised` is accordingly a dead letter. Every verb ships with its
  native generator or does not ship.
- **Any path by which a model authors a fact.** The Qwen persistence verbs stay off until they
  fact-check against the speaker's beliefs (§4). LLM-generated affordances — "options born from
  the conversation" — are a model-invented fact with a click target; options derive from engine
  state only.
- **A `lie` verb, yet.** Deception is designed for (`claims.deceptive`), but it multiplies the
  audit surface of every belief write. Truthful transmission first; `lie` arrives only once step
  4's claims are stable, as a claim contradicting the speaker's own belief.
- **New relationship dimensions.** Five of the existing eight barely exist in behaviour (§5);
  widening a vector nobody fills fixes nothing. Revisit only if post-slice play shows `rivalry`
  cannot carry what it must.
- **A planning engine.** Goals-as-rows plus one candidate term that reads them is the whole
  requirement; GOAP is a six-week trench the argmax does not need.
- **The full i18n gender retrofit, now.** ~234 `(a)` brackets and ~200 emit sites storing display
  names; do the two-line dossier fix, schedule the rest as its own project (ADR-0010 governs).

One process note that is really a build item: this project has no typecheck, and at least three
bugs in this chain (the `publish`-an-event-id bug, the `about`-pair `String()` bug, dropped
motivation keys) were type errors Node silently stripped. `tsc --noEmit` in CI is an S that pays
for itself weekly.

---

*Grounded in the six station reports (arch-01…06) and the synthesis of 2026-09-01; every
load-bearing number above was re-measured against the tree and `data/long.sqlite` on 2026-09-01,
after that day's fixes (gift→`nourish` with the shared `HUNGRY_ENOUGH` threshold in
`src/world/survival.ts`; infidelity published to the place; the gossip `about` pair split;
`unfaithful` whitelisted; `nextRung` disclosure; the idempotent granary seed).*
