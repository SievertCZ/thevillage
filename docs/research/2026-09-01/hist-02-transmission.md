# hist-02 — Transmission: how information enters the village, who carries it, and what outlives them

**Actor:** Claude Code (`actor_type: claude`) · **Source:** claude · **Date:** 2026-09-01
**Scope:** the spine of `HISTORICAL EVENT → REGIONAL PRESSURE → CARRIERS → CLAIMS → BELIEFS → …`,
plus the century extension `… → MEMORY → TRANSMISSION → GENERATIONAL MEMORY`.
**Status:** read-only audit. No file in the repo was modified.

**Evidence base — my own run, not a quoted one:**
`node --no-warnings src/run.ts --fresh --days 60 --seed 777 --db <scratch>/hist-transmission.sqlite`
→ tick 240, 34 characters, **7 alive**, 5,758 intents, 643 beliefs, 68 claims, 817 memories.
Plus four probe suites driven through the real `execute()` / `src/agent/beliefs.ts`
(`<scratch>/t02/probe-a.mjs`, `probe-b.mjs`, `probe-c.mjs`, `measure.mjs`, `m2.mjs`).
Port 8787 and `data/world.sqlite` were never touched.

---

## 0. The one-paragraph answer

The claim machinery shipped on 2026-09-01 and it works — but it is a machine for passing
**one of eight kinds of accusation about a named villager, exactly one mouth, and no further.**
In 60 days it produced 68 claims, **all of them first-hand** (`heard_from IS NULL` in 68/68,
`hops = 0` in 68/68) and 25 `told` beliefs, **every one at `hops = 1`**. Not one story in the
world's history has ever reached a third person. A proposition cannot usefully be about an event,
a place, a doctrine or a distant city — not because the schema forbids it (it does not:
`propositions` has no foreign key and `World.propositionId` validates nothing at runtime), but
because the two gates that decide what may travel are hard-coded lists of **person-shaped social
accusations**, and the renderer prints `subject: "?"` for anything that is not a `characters`
row. Two people can never hold different *meanings* of one event — only different *strengths* of
one shared proposition row, and the distortion function is explicitly documented as widening the
data and never the sentence. A stranger cannot walk in as a native adult; the only mid-life
character writers are `/api/join` (account-gated, `mind = 'human'|'external'`) and `bearChild`
(hard-codes `age = 0`). A player's spoken answer becomes a `messages.text` row and an
`events.payload.said` string that live forever, are legible to exactly two people, feed an NPC's
prompt for **two days**, and become no claim, no proposition and no belief — nobody can ever
repeat it.

---

## 1. The claim/belief/gossip machinery as it now stands

### 1.1 The three stores and their sole writers

| Store | Schema | Writers |
|---|---|---|
| `propositions` | `src/core/db.ts:186` — `id, kind, subject, object` | **one**: `World.propositionId` (`src/world/engine.ts:520`, `INSERT` at `:532`) |
| `truth` | `src/core/db.ts:194` | **one**: `World.setTruth` (`engine.ts:541`) |
| `beliefs` | `src/core/db.ts:200` — plus `hops` | **four**, all in `src/agent/beliefs.ts`: `witness` `:79`, `toldAbout` `:178`, `sawThat` `:259`, `heardThat` `:348` |
| `claims` | `src/core/db.ts:216` | **one**: the `gossip` handler, `src/world/engine.ts:2190` |
| `messages.claim_id` | `src/core/db.ts:270` | **one**: same handler, `engine.ts:2210`. Every other insert site hard-codes `NULL` — `engine.ts:3648` (`speak`), `onboarding.ts:163`, `onboarding.ts:281`, `server.ts:1428` (`speakBack`). |
| `rumours` | **not in `SCHEMA`** — created ad hoc by `src/llm/qwen.ts:142`, read by `src/adapter/server.ts:1634` | `spinARumour` only, dead while `QWEN_BASE_URL` is unset |

Measured in my run: `messages` = 848 rows, `with_claim = 68` — exactly the `Gossiped` count.
`claims.deceptive` = 0 in 68/68 (no writer exists). `chronicle` = **0 rows**; the table has
**no `INSERT` anywhere in `src/`** — the chronicle is recomputed from `events` at request time
(`chronicleOf` / `chroniclePayload`, `src/adapter/chronicle.ts:259`, `:389`).

### 1.2 What a proposition can be ABOUT — the enumeration

`PROPOSITION_KINDS` (`src/core/types.ts:339-360`) — **17 kinds**:

    owns · has_stock · price · located · stole · killed · lied_to · owes · allied ·
    hostile · wants_office · starving · took_bribe · courting · unfaithful · works_for · skimmed

That list is a TypeScript union only. **Probe A1** drove
`world.propositionId('burned_at_stake', 'per_hus', 'constance')` through the real engine and it
was **accepted and written**: `prop_00001 {kind:"burned_at_stake", subject:"per_hus",
object:"constance"}`. The project has no `tsc --noEmit`, so the union is documentation, not a
check. **Probe A2** wrote `killed:ch_council_constance:per_jan_hus` — a subject that is not a
character. Also accepted. There is no foreign key on `propositions.subject`.

So the schema **does** allow a claim about an event in a distant city. Three narrower gates stop
it from meaning anything:

**Gate 1 — `socialKnowledge`'s whitelist** (`src/agent/beliefs.ts:412-420`) hard-codes **eight**
of the seventeen kinds:

    works_for · stole · skimmed · owes · took_bribe · courting · lied_to · unfaithful

This is the sole feed for both the `gossip` handler's `held` lookup (`engine.ts:2168`) and the
native gossip candidate generator (`native.ts:1774`). `killed`, `allied`, `hostile`,
`wants_office`, `starving`, `located`, `owns` are **unspeakable**: they can be believed and never
told. **Probe A6** confirmed it — gossiping a `killed` proposition returns
`{"ok":false,"code":"nothing_to_tell"}`.

**Gate 2 — `publish`** (`engine.ts:1116`) is the only path from a world happening into a belief,
and its `kind` parameter is a four-member union: `'works_for' | 'skimmed' | 'stole' |
'unfaithful'`. It also requires a `placeId` with people standing in it (`world.charactersAt`).
Anything that happens off the map cannot become anyone's belief at all.

**Gate 3 — the renderer.** `gossip` does `world.character(held.subject)` (`engine.ts:2226`) and
falls back to the literal string `'?'`. **Probe A5** gossiped `lied_to:per_jan_hus:the_church`
successfully and the event read `{"subject":"?","object":"the_church"}` — the village passed the
rumour on and **could not name who it was about.** The same applies to `learnedIllOf`
(`relationships.ts:1799`), which returns 0 unless the subject resolves and the kind is in
`ILL_REPUTE` (5 kinds: `stole` .9, `took_bribe` .85, `skimmed` .75, `unfaithful` .7,
`lied_to` .6).

**Answer to the slice's central question: yes structurally, no usefully.** A row can be written
about Constance today. Nothing in the engine can name it, publish it, weigh it, or let a native
mind propose telling it.

### 1.3 What actually travelled in 60 days

    beliefs by source:   witnessed 618  ·  told 25          (told = 3.9 %)
    beliefs by hops:     hops 0 → 618   ·  hops 1 → 25      ·  hops >= 2 → 0
    claims:              68, avgconf 1.00, maxhops 0, deceptive 0, first-hand 68/68
    social kinds seen:   works_for (88 witnessed) · skimmed (28 wit / 23 told) · stole (20 / 2)
    widest proposition:  prop_00026 `skimmed ch_pell` — 16 holders, credence 0.196 … 1.00

Three of the eight whitelisted kinds ever occurred. `owes`, `took_bribe`, `courting`, `lied_to`
and `unfaithful` produced no belief at all. 82 `wants_office` propositions exist in `truth` and
**not one belief about any of them** — nobody in the village knows who is standing for bailiff.

---

## 2. Distortion and certainty

### 2.1 How `heardThat` degrades a story

`src/agent/beliefs.ts:322-378`. Three terms, all constants at `:44-57`:

    credence = clamp01( speakerConfidence
                        × clamp01(0.30 + 0.45 · trustInSpeaker)     // TRUST_FLOOR / TRUST_GAIN
                        × 0.80^(hops-1) )                            // HOP_DECAY
    value    = 0.5 + (value − 0.5) · (0.40 + 0.60 · credence)        // SHARPNESS_FLOOR
    error    = min(0.6, 0.2 + 0.15·(hops−1))
    hops     = speakerHops + 1

Measured live in **probe B**, a forced three-mouth chain (I drove it by hand; natives never reach
it):

| mouth | value | confidence | hops |
|---|---|---|---|
| witness | 1.000 | 1.000 | 0 |
| 1st hearer | 0.785 | 0.285 | 1 |
| 2nd | 0.626 | 0.068 | 2 |
| 3rd | 0.552 | 0.019 | 3 |

The decay is real and well shaped. **The problem is that it is fatal one mouth too early.**
`tellingWorth` (`native.ts:216-238`) ends `× k.confidence` and is tested against
`WORTH_TELLING = 0.45` (`native.ts:241`). The absolute ceiling on a heard belief is
`1 × (0.30 + 0.45·1) × 1 = 0.75`, at perfect trust; the observed mean for a `told` `skimmed`
belief in my run was **0.325**. So a native mind can essentially never clear the retelling floor
with something it was told. **This is why 68 of 68 claims are first-hand and zero beliefs exceed
`hops = 1`. The village's information horizon is exactly one mouth, and it is arithmetic, not
chance.**

### 2.2 Corroboration is impossible

`heardThat:340` — `if (existing && existing.confidence >= credence) return false;`
§6 step 3 of `docs/social-causality-architecture.md` promised "relax `>=` to `>` so corroboration
accumulates". **It did not ship.** `credenceOf` is a pure function of (speaker confidence, trust,
hops), so a second independent witness telling the same man the same thing computes an identical
credence and is rejected.

**Probe C4**, two independent eyewitnesses telling one man `skimmed ch_hale`:

    first  telling → value 0.79  confidence 0.30  source_character_id ch_ivo
    second telling → value 0.79  confidence 0.30  source_character_id ch_ivo   (unchanged)
    claims table: 2 rows                                                       (both recorded)

The assertion is on the record and the head did not move. Two witnesses are worth exactly one.

### 2.3 Can two people hold different MEANINGS of one event?

**No. Only different confidences of one shared row.** This is deliberate and documented — the
`widened()` comment at `beliefs.ts:290-303` states the rule in full:

> "the DATA widens, the SENTENCE does not. […] An engine that rewrote the proposition would be
> authoring a fact nobody asserted. So the proposition stays exactly what was claimed and only
> the strength attached to it softens."

Mechanically: `gossip` passes `held.propositionId` verbatim to `heardThat`, which upserts on
`(character_id, proposition_id)`. Every holder of "Hus died at Constance" would hold **the same
`prop_xxxxx`**, differing only in `value`, `confidence`, `error`, `hops` and
`source_character_id`.

**Probe A3** shows the owner's two readings *are* expressible — as **two separate propositions**
(`lied_to:per_jan_hus:the_church` and `killed:per_jan_hus:for_the_truth`), independently held at
independent credences. What does not exist is any link saying they are two readings of **one
event**, any way for one to travel and mutate into the other, and — because of Gate 1 — any way
for the second to travel at all.

One asymmetry worth recording: `value` can legitimately be 0 or 1 for the same proposition
(`publish` writes `works_for … 0` when employment ends, `engine.ts:3416`), so flat contradiction
between two eyewitnesses **is** representable. But `widened()` has `SHARPNESS_FLOOR = 0.4 > 0`,
so retelling can never carry a value across 0.5. **Distortion can weaken a story; it can never
invert one.** Inversion would need `lie`, which does not exist (`claims.deceptive` has no writer).

---

## 3. Who comes into the village

### 3.1 Every writer of `characters`

Three, and only three:

1. `insertChar` — `src/seed/village.ts:416`, called at `:462` (the seeded villagers) and `:466`
   (the extras). **Seed time only.** Both callers are inside `seedVillage`.
2. `POST /api/join` — `src/adapter/server.ts:878`. Mid-run, and it is a genuine arrival: it
   allocates `ch_pNNNN`, spawns at `pl_square` (or the retreat for `mind='external'`), emits a
   **public `Arrived`** event (`:930`), and runs `beginLife` (`:943`) — which walks a real guide
   to the square, emits `Newcomer`, writes a message, two memories, `applyFeeling` on both sides,
   and possibly bread plus a `DEBT` memory (`src/world/onboarding.ts:125-232`).
   **But:** it requires an `accounts` row and a session token, and `mind` is `human` or
   `external`. It cannot make a native.
3. `bearChild` — `src/world/birth.ts:313`. Mid-run, makes a **native**.

### 3.2 Can a stranger walk in today?

**A native adult stranger: no.** **Probe B1** called `bearChild` with an adult's parameters and
the engine accepted the row and picked the person up immediately — `livingCharacters()` went
34 → 35, `decide()` returned an intent (`rest`), `execute()` accepted a `speak`. So the
*insertion* is live-safe. What is wrong is the row it writes: `birth.ts:317-331` hard-codes
`age = 0`, `age_years = 0`, `coin = 0`, `food_days = 2`, `house_id = NULL`, `account_id = NULL`,
and gives no inventory and no relationships. The probe's "pilgrim" came out `age=0`.
**There is no code path in the repository that creates an adult native mid-run.**

Two smaller findings on the same path:

- `AGE_GATE` (`engine.ts:846`) covers only `work, tend, steal, assault, claim_office, support`.
  `speak`, `gossip` and `ask_about` are ungated — probe B1's day-old infant spoke successfully.
  For a generational layer this cuts both ways: a child is a lawful rumour vector from birth.
- `execute()` crashes on `intent.justification.memoryIds` when absent (`engine.ts:903`,
  `.slice(0,3)` with no `?? []`, unlike `causeEventIds` two lines above). Any new caller must
  supply both keys.

**What a minimal arrival would need**, smallest first: a `newcomer(db, {...})` beside `bearChild`
in `src/world/birth.ts` taking `ageYears`, `coin`, `foodDays`, a `nature` and `sensitivities`,
writing the same `characters` row `insertChar` writes; a `region`/`origin` column or a `located`
proposition so the village can tell where he says he is from; and a caller — the natural one is
`outsideWorld()` in `src/world/warfare.ts:243`, which already runs once a tick and already owns
the outside.

### 3.3 The population problem the century will hit first

My 60-day run ended with **7 of 34 alive** — 16 dead of hunger, 11 of illness, **1 birth**. Acts
per phase fell from 33 to 5. At that rate the village is empty inside one game year, and a
hundred years of generational memory has nobody to carry it. Whatever the memory layer looks
like, it is downstream of demography (another slice's problem, but it invalidates any century
measurement taken today).

---

## 4. Travel and the outside world

`places.region` (`db.ts:44`, default `'village'`). Two regions exist: `village` (18 places) and
`town` (1 — `pl_town`, "Meridan Market", `village.ts:141`, owner `ch_veska`, who lives in the
village). `routes` seeds one long road: `['pl_square','pl_town',3]` (`village.ts:174`).
`World.pathTo` (`engine.ts:379`) charges a leg **only when it crosses a region boundary**
(`here.region !== there.region`, `:392`) — ADR-0013 honoured. `move` (`engine.ts:2437`) turns a
crossing into `setBusy(actor, tick+cost, 'travel:<dest>')` and `tick.ts:129-147` delivers the
traveller and emits `Arrived`.

**Measured: nobody ever went.** All 106 events at `pl_town` in 60 days are `PriceDrift` (101),
`PriceChanged` (4) and `Taxed` (1). **Zero `Moved`, zero `Arrived`, zero `Gossiped` at
`pl_town`.** The market town is a price table with a name, not a place people visit; it is read
only through `localPrice` / `localCost` (`native.ts:248`), which query
`prices JOIN places WHERE region = ?` without anyone going anywhere.

**Is there anywhere for news to come from?** There is exactly one seam, and it is the wrong
shape. `src/world/warfare.ts` maintains an `outside_world` table (`war_intensity` 0–2) and emits
`WarNews` / `LevyCalled` with **`placeId: null, visibility: 'public'`** (`:100`, `:157`, `:192`,
`:197`). My run produced two (`ev.warNears`, `ev.warRecedes`). Those events reach the chronicle
projection (`chronicle.ts:275`, `WHERE visibility = 'public'`) — a **player-facing panel** — and
**nowhere else**. They call no `publish`, and write no proposition, no truth row, no belief and
no claim. No villager knows there is a war on.

That is precisely the failure mode the owner named: the world already has a channel that
delivers an objective system message about a distant event to a screen, bypassing every person in
the village. It is `WarNews`.

---

## 5. Messages and carried words — what survives of a player's answer

### 5.1 The data, measured

**Probe C1** ran the real `speak` handler with the owner's sentence. What exists afterwards:

    messages  { id: msg_00001, from_id, to_id,
                text: "Hus was no heretic. They burned him for telling the truth.",
                register: 'plain', claim_id: NULL, sent_tick, deliver_tick, delivered: 0, spoken: 1 }
    events    { type: 'Spoke', visibility: 'local', text_key: 'ev.spoke',
                payload: { message: 'msg_00001', said: '<the full sentence>', register: 'plain' } }

    claims created ................ 0
    propositions created .......... 0
    beliefs the listener gained ... 0
    memories the listener gained .. 0   (a first meeting would add `mem.metFirstTime`, nothing else)

`speak` (`engine.ts:3642-3677`) hard-codes `claim_id = NULL` at `:3650`. The same is true of
`speakBack`'s insert of the NPC's *reply* (`server.ts:1428`). The gossip handler is the only code
in the repository that stamps a `claim_id`.

`ask_about` (`engine.ts:4318`) is thinner still: it writes **no message at all**, only an `Asked`
event with `payload.subject` as free text, and answers with a `Reacted` event carrying an
`impressionKey`. The asker gains no belief. Nothing about the question or the answer is durable
beyond the event rows.

### 5.2 Who can read it, and for how long

Four readers of `messages` exist (`grep 'FROM messages'`):

| Reader | Scope | Window |
|---|---|---|
| `src/world/perception.ts:249` | undelivered inbox for the addressee | until `delivered = 1` |
| `src/agent/speech.ts:174` — the dossier's `exchange` | the two participants only | `LIMIT 6` **AND `sent_tick >= tick − 8`** — 8 phases = **two days** |
| `src/adapter/server.ts:2111` — `/api/person/:id` conversation | the two participants only | `LIMIT 40`, all time |
| `src/llm/qwen.ts:104` | dormant (`QWEN_BASE_URL` unset) | — |

**Probe C2**: a bystander standing in the same room `observe()`s the event as
`{type:'Spoke', text:{key:'ev.spoke', params:{actor:'Bela Ruskin', target:'Dren Coll'}}}`.
**The words are not in it.** `ev.spoke` renders "X spoke to Y"; only `ev.said` (the NPC's own
model-written reply) interpolates `{said}`. A third party in the room never learns what was said.

### 5.3 The verdict on the owner's requirement

> *in 1415 someone asks the player in the tavern "was Hus a heretic?" The answer is remembered,
> passed on, and in 1433 that old sentence can still have consequences.*

- **Stored forever?** Yes — `messages` and `events` are append-only, nothing deletes them, and
  `/api/person/:id` will still show the sentence on day 100 or day 36,500.
- **Remembered by the person you told?** For **two days**, as prompt context in her dossier.
  After that she is amnesiac about it. It is never a memory row and never a belief.
- **Passed on?** **No.** It is not a claim, so `gossip` cannot find it (`socialKnowledge` reads
  `beliefs JOIN propositions`, not `messages`); no other verb reads `messages` at all.
  **Probe C3**: the listener's `socialKnowledge` after being told is unchanged —
  `works_for, works_for, skimmed, works_for`. Nothing the player says can be repeated by anybody.
- **Consequences in 1433?** **No.** Beliefs change exactly two decisions in the whole engine —
  `hire` and `lend`, both via `disreputeOf` (`crime.ts:202`, kinds
  `stole/skimmed/took_bribe/lied_to`, `value > 0.5`) — plus `gossip` itself. A sentence that is
  not a belief moves nothing. Measured: 82 of 5,758 intents cite a `beliefId` (**1.4 %**), all of
  them `gossip`, `hire` or `lend`.

**And over a century: can a sentence said in 1415 be quoted at somebody in 1514?** The row will
still be there and the `/api/person` transcript will still render it. **No character can reach
it, and no code path renders another person's conversation to a third party.** It is an archive,
not a memory.

---

## 6. The century extension — memory across generations

### 6.1 Can what a person knows outlive them?

**The rows do; nothing reads them.** `endLife` (`birth.ts:333`) is one statement:
`UPDATE characters SET alive = 0, died_tick = ?, death_cause = ? …`. **Probe B3** counted before
and after a death: beliefs 6 → 6, memories 2 → 2, relationships 66 → 66, claims 1 → 1. Nothing is
deleted, nothing is cascaded, nothing is orphan-collected. ADR-0005 holds absolutely — there is
no `DELETE FROM memories|beliefs|relationships|suspicions|claims` anywhere in `src/`.

In my 60-day run: **483 beliefs, 505 memories and 42 claims belong to dead people.** 110
propositions have a dead subject. 46 beliefs about the dead are still held by the living. All of
it is inert: every reader of `beliefs`, `memories` and `suspicions` is keyed by a living
`character_id`, and the dead never act.

**So the two layers the coordinator asked about are already physically separate and must stay
so.** The engine's record of what happened is `events` + `truth` + `causal_edges` (immutable,
agent-unreadable by I-1). A villager's inherited version would be a `beliefs` row with
`source = 'told'` and a large `hops`. There is today no code that could merge them: no agent-side
`SELECT` against `truth` exists — `grep 'FROM truth'` yields only `World.truth`, called from
`engine.ts` and metrics. The wall is intact and the century can be built on it.

### 6.2 Is there a channel from one generation to the next?

**Yes, and it already works. Say this loudly.** **Probe B2/B4** ran the sequence end to end:

    old man witnesses `took_bribe ch_elara`     → value 1.000, confidence 1.000, hops 0
    old man gossips it to the young man          → value 0.785, confidence 0.285, hops 1
    old man DIES (endLife)                       → young man's belief unchanged
    young man retells it to a third              → value 0.626, confidence 0.068, hops 2
    third retells it to a fourth                 → value 0.552, confidence 0.019, hops 3

Every step went through the real `execute()` and wrote a real `claims` row.
`beliefs.source_character_id` still points at the dead man — **the provenance chain survives its
own origin**, which is exactly "grandfather said". The credence falls monotonically and the value
drifts toward the indeterminate. **The century's memory layer is mostly already built.**

Three things stop it firing on its own:

1. `WORTH_TELLING = 0.45` versus a ceiling of 0.75 on any heard belief — I had to force every hop
   above; natives produced zero. Over a century a story would die inside one generation.
2. There is no parent→child preference anywhere in the gossip generator (`native.ts:1839` picks
   `rumours.find(r => r.k.subject !== o.id && r.k.object !== o.id)` — the first item worth
   telling, then scores by `familiarity`/`trust`). A dying man has no bias toward his own blood.
3. Nothing makes an old belief worth passing on. `tellingWorth` reads curiosity, rivalry, secrecy
   and confidence; the age of a belief is not a term, and confidence only falls.

### 6.3 Inherited grudge must not be a copy

**Nothing copies relationship state across a birth or a death today.** Verified: the only writers
of `relationships` are `applyFeeling` / `getRelationship` in `src/world/relationships.ts` and
`decayFeelings`; `bearChild` writes no relationship row at all, and `endLife` writes none either.
`bearChild`'s own comment states the principle for `nature` — *"Its nature is drawn rather than
inherited… an initial condition, never a destiny"* (`birth.ts:293`).

**The lawful alternative in terms of the tables audited here** is that a grudge is inherited as a
*claim*, never as a `dims` vector: the parent's `beliefs` row about the other family passes
through `gossip` → `claims` → the child's `beliefs` at `hops+1` and a lower credence; the child's
`relationships.dims` then move only through `learnedIllOf` (`relationships.ts:1799`), scaled by
the credence the child actually arrived at. The feeling is *earned from a sentence*, so it is
weaker than the parent's, it is traceable to a named mouth, and it can be **disproved** — which
`child.rivalry = parent.rivalry` never can.

### 6.4 Forgetting

| Thing | Decays? | Where |
|---|---|---|
| `relationships.dims` | **Yes** | `decayFeelings` (`relationships.ts:736`), every 4 phases; a strong mature bond at 1/7 the bare rate. Called at `tick.ts:225`. |
| stock/price belief confidence | **Yes, at read time** | `believedStock` (`beliefs.ts:135`), `confidence × max(0, 1 − age/12)`. Computed, never stored. |
| **social belief confidence** | **NO** | `whatTheyThink` (`beliefs.ts:381`) returns the stored `confidence` raw. No age term, no sweep. A rumour heard on day 3 is exactly as strong on day 36,500. |
| `memories.faded` | **NO** | `grep` finds no `SET faded`, no `UPDATE memories`, no `DELETE FROM memories`. All 817 memories in my run are `faded = 0`. The column and `types.ts:439` ("Memories are never deleted, only faded") describe an intention with no implementation. |
| `suspicions.weight` | **NO** | Never updated, never deleted. `markSolved` (`crime.ts:326`) touches only `crimes.solved_tick` and clears nothing. My run: **118 suspicions, mean weight 0.837, oldest since tick 113, none ever reduced.** |
| `claims` | n/a — correctly permanent | an assertion is a historical fact |

**Over a century this is fatal, exactly as the coordinator says.** Suspicion is a monotonically
accumulating social weapon feeding `disreputeOf` → `hire`/`lend` scoring, with no forgiveness and
no path for a disproved claim to turn on whoever spread it. At day 60 the village already carries
118 permanent grudges among 7 survivors.

### 6.5 The institutional layer

**The `chronicle` table has zero writers in `src/`** — I grepped every `INSERT`. What exists is a
projection: `chronicleOf` / `chroniclePayload` (`src/adapter/chronicle.ts:259`, `:389`) assembles
lines from `events WHERE visibility = 'public'` (`:275`) at request time, filtered by
`discoveredBy(world, readerId)` (`:235`) — places the reader has acted in, plus people they have
a relationship with. It is served from `/api/chronicle` (`server.ts:1514`).

So: **it is a UI panel, not a document.** No character reads it (`grep chronicle src/agent
src/world` returns only comments). Nothing a chronicle says can enter anyone's `beliefs`. There
is no parish register, no `documents` table, and no place where memory lives outside a head —
and therefore no way for 1514 to know anything 1434 did not hand down through mouths that each
halve the credence.

---

## 7. What is missing — the parts list, smallest first

Each item names the existing table it attaches to. **No design; these are parts.**

| # | Part | Attaches to | Size |
|---|---|---|---|
| 1 | Relax `heardThat`'s `>=` to `>` and let a second independent teller add credence rather than be refused | `beliefs.ts:340` | XS |
| 2 | Lower `WORTH_TELLING` or stop `tellingWorth` multiplying by raw `confidence` — today the retelling floor (0.45) exceeds the practical ceiling on a heard belief (~0.33), which is the single arithmetic reason no story has ever reached a third person | `native.ts:216,241` | XS |
| 3 | Age-gate `speak`/`gossip`/`ask_about`, or accept that a day-old infant is a lawful rumour vector (probe B1) | `AGE_GATE` (`engine.ts:846`) | XS |
| 4 | Decay `beliefs.confidence` with age for social kinds, the way `believedStock` already does for shelves; and a sweep that sets `memories.faded = 1` — the column exists and has no writer | `beliefs`, `memories` | S |
| 5 | Four-speed suspicion decay plus a "disproved" path that turns on the spreader (rumour fastest, witnessed slow, conviction slowest, disproved sharp — with `trust`/`respect` down and `rivalry` up toward whoever said it) | `suspicions`, `crimes.solved_tick`, `claims.asserted_by` | S/M |
| 6 | **Widen the two hard-coded kind lists.** `socialKnowledge`'s 8-kind whitelist (`beliefs.ts:415`) and `publish`'s 4-kind union (`engine.ts:1121`) are what make a proposition person-only. Everything else in this report is downstream of them | `beliefs.ts`, `engine.ts` | S |
| 7 | A **non-person subject** that renders: either a `subjects`/`entities` table (a person outside the village, a city, a council, a doctrine) that `world.character()` falls back to, or a `subject_kind` column on `propositions`. Today `gossip` prints `'?'` for anything not in `characters` | `propositions.subject` | S/M |
| 8 | A `newcomer()` writer beside `bearChild` that inserts an **adult** native with an age, a purse and an origin, plus a caller in `outsideWorld()`. Everything downstream already works — probe B1 proved a mid-run insert is picked up immediately by `livingCharacters`, `decide` and `execute` | `characters`, `src/world/birth.ts` | S |
| 9 | Give an arriving outsider a **stock of beliefs on arrival** — `sawThat`/`heardThat` rows about wherever he came from — so a traveller is a carrier and not just a body | `beliefs`, on top of #7 and #8 | S |
| 10 | `tsc --noEmit` in CI. `propositionId` accepted `kind: 'burned_at_stake'` at runtime (probe A1) and `publish`'s 4-kind union already carries a documented violation it never caught (`engine.ts:1119`) | build | S |
| 11 | Route `WarNews` and every future outside event **through a carrier instead of a public broadcast**: no `placeId: null, visibility:'public'` event may be the only record of a distant happening. It should become a `truth` row nobody can see, plus beliefs seeded on whoever was there | `warfare.ts:100,157,192`, `publish` | M |
| 12 | Make a player's spoken sentence attachable to a claim: an optional `about` on `speak`, so `messages.claim_id` gets its second writer and an answer in a tavern becomes a proposition somebody can hold and repeat | `messages.claim_id`, `speak` (`engine.ts:3648`) | M |
| 13 | An **event identity** several propositions can point at, so "he was a heretic" and "they killed him for telling the truth" are two readings of one thing rather than two unrelated rows. The only genuinely new table in this list | new, referenced from `propositions` | M |
| 14 | `lie` — a claim whose `value` contradicts the speaker's own belief. `claims.deceptive` has waited for its writer since ADR-0002 and is 0 in 68/68 | `claims.deceptive`, grammar | M |
| 15 | A **document/register**: something a character can read and gain a belief from, distinct from the player-facing chronicle projection. There is no such table and `chronicle` is not it (zero writers, computed per request, read only by `/api/chronicle`) | new, or `chronicle` given a writer *and* a character-side reader | M |
| 16 | Make a belief change more than two decisions. Today only `hire` and `lend` read one (`disreputeOf`, `crime.ts:202`); 82 of 5,758 intents cite a belief (1.4 %) | `native.ts` candidates | M |

---

## 8. Twelve-line summary

1. **A proposition can be about**: one of 17 `PROPOSITION_KINDS`, subject an arbitrary string — the schema has no FK and `propositionId` accepted a made-up kind `burned_at_stake` at runtime (probe A1).
2. **But it can only TRAVEL** if its kind is in `socialKnowledge`'s 8-kind whitelist (`beliefs.ts:415`), and it can only ENTER a head from the world if it is in `publish`'s 4-kind union (`engine.ts:1121`) at a place with people standing in it.
3. **A claim about Constance is writable and unusable**: gossiping `lied_to:per_jan_hus` succeeded and the event rendered `subject: "?"` — the village passed it on and could not name who it was about (probe A5).
4. **Two people cannot hold different meanings of one event** — only different strengths of one shared `proposition_id`. `widened()` (`beliefs.ts:290`) says so explicitly: the data widens, the sentence never does.
5. The owner's two readings are expressible only as **two unrelated propositions**; nothing links them to one event, and only one of the two kinds is on the whitelist.
6. **Distortion works and dies one mouth too early**: measured 1.000 → 0.285 → 0.068 → 0.019 across three forced hops, but `WORTH_TELLING = 0.45` exceeds the 0.75 ceiling on any heard belief, so **68/68 claims and 25/25 `told` beliefs in a 60-day run are first-hand, `hops <= 1`.** No story has ever reached a third person.
7. **Corroboration is impossible**: two independent witnesses telling one man the same thing leave his confidence at 0.30 unchanged (`>=` guard, `beliefs.ts:340`) — probe C4.
8. **A stranger cannot walk in.** Only `insertChar` (seed-time), `/api/join` (account-gated, human/external) and `bearChild` (hard-codes `age = 0`) write `characters`. A mid-run insert **is** picked up instantly by `livingCharacters`/`decide`/`execute` (probe B1) — the missing part is a `newcomer()` writer with an age and a purse, plus a caller in `outsideWorld()`.
9. **There is nowhere for news to come from.** The market town is a price table nobody visits (106 events at `pl_town`, all `PriceDrift`/`PriceChanged`/`Taxed`, zero `Moved`). `WarNews` is emitted `placeId: null, visibility: 'public'` — an objective system message straight to a player panel, producing no claim, no belief and no carrier. That is the exact failure the owner forbids, already in the tree.
10. **Of a player's spoken answer, what survives**: the text in `messages` and in `events.payload.said`, forever, legible to the two participants only; it feeds the NPC's prompt for **two days** (`speech.ts:180`, `sent_tick >= tick − 8`); a bystander in the room sees "X spoke to Y" without the words; it becomes **no claim, no proposition, no belief and no memory**, and nobody can ever repeat it. In 1514 the row is still there and no character can reach it.
11. **The century's memory layer is mostly already built**: `endLife` deletes nothing (483 beliefs, 505 memories and 42 claims of the dead survive intact), a belief passes from a dying man to a young one at a lower credence with the dead man still named as its source, and nothing anywhere copies relationship state across a birth or a death. The lawful inherited grudge is a claim re-earned through `learnedIllOf`, not a copied `dims` vector.
12. **Nothing forgets.** Relationships decay; social belief confidence never does; `memories.faded` has no writer (817/817 unfaded); suspicion never decays and `markSolved` clears none (118 permanent grudges among 7 survivors at day 60). And there is no institutional memory: the `chronicle` table has **zero writers**, is recomputed from `events` per request, and is read only by `/api/chronicle` — a panel, not a document.
