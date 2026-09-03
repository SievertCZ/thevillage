# arch-03 — Witness, Belief, Claim, Gossip, Distortion

Read-only architecture audit of `C:\Users\Jan\PhpstormProjects\Living Village`.
Nothing in the repo was modified. Live world on port 8787 / `data/world.sqlite` untouched.

**Evidence base**

- Fresh run: `node --no-warnings src/run.ts --fresh --days 60 --seed 777 --db <scratch>/arch-claims.sqlite`
  → 4609 acts, 789 refused (85% accepted), tick 240, day 61, 34 characters ever, 5 alive at the end.
- A probe (`<scratch>/probe-gossip.ts`) run against a **copy** of that database
  (`probe.sqlite`), driving `execute()` directly.

---

## 0. Executive answer

The invariant **"World owns reality. Agents own experience"** is architecturally intact
and physically enforced: no agent path reads `truth` except two declared exceptions.
The witness constraint is **real, not accidental** — a fact known to 16 of 34 people and
to 2 of 34 in the same run, and 23 belief rows that disagree with `truth`.

What is missing is the second half. Information has **no life of its own**:

| Piece | State |
| --- | --- |
| `truth` / `beliefs` split | live, 645 belief rows, works |
| Witness → belief | live, real physical constraint |
| Belief → action | live for `has_stock` only; **social beliefs drive nothing** |
| Belief → claim | **absent** — `claims` has no writer anywhere in the repo |
| Claim → belief | present as `heardThat`, **works**, but no caller in a native run |
| Distortion on retelling | **absent** — no decay, no drift, no mutation |
| Rumour voice | present, reachable, dead for lack of a `Gossiped` event |

Every belief in the world is `witnessed`. Sixty days of thirty-four people produced
**zero** `told` beliefs, **zero** `Gossiped` events, **zero** `gossip` intents, **zero**
`claims` rows.

---

## 1. The witness model

There is no single "perception" gate. There are **four distinct channels**, and only
one of them is a genuine witness model.

### 1a. Stock knowledge — a per-phase sweep

`src/world/tick.ts:154`

```
for (const place of world.places()) witnessPlace(world, place.id);
```

`src/agent/beliefs.ts:63-77` — `witnessPlace` reads `world.charactersAt(placeId)` and
writes a `witnessed` belief for every person standing there, for every priced good.

**The constraint is real.** Standing elsewhere means your number goes stale, and it
decays: `believedStock` (`src/agent/beliefs.ts:102-106`)

```
const age = world.tick - row.updated_tick;
const confidence = clamp01(row.confidence * Math.max(0, 1 - age / (STALE_AFTER * 2)));
const error = Math.min(8, age * 0.6);
```

Live proof from the run: `has_stock` beliefs range from 1 to **237 ticks stale**, mean
101.3. This is the only belief kind that changes what a native mind does
(`plannedStock` at `src/agent/native.ts:521, 859, 1311, 1470, 1665, 2254`), and it is why
789 of 5398 intents were refused — agents walking to shops that had sold out.

### 1b. Social facts — co-presence at commit time

`src/world/engine.ts:1114-1131`

```
function publish(world, kind, subject, object, value, placeId, exclude = [], chance = 1): ID {
  const pid = world.setTruth(kind, subject, object, value);
  for (const w of world.charactersAt(placeId)) {
    if (exclude.includes(w.id)) continue;
    if (chance < 1 && !world.rng.chance(chance)) continue;
    sawThat(world, w.id, kind, subject, object, value);
  }
  return pid;
}
```

Called from exactly five places: `engine.ts:2261` (hire, at the workplace),
`engine.ts:3222` (hire, in the room), `engine.ts:3258` (dismiss), `engine.ts:3292` (quit),
`engine.ts:2833` (skim, `chance = 0.34`, `exclude = [actor]`), plus the broken infidelity
call at `engine.ts:1392` (see §4e).

**This is the real constraint, and the data proves it.** Believers per `works_for`
proposition, out of 34 people:

```
ch_m01  works_for ch_tovin   16 believers   0 wrong
ch_pell works_for ch_tovin   13 believers   0 wrong
ch_ivo  works_for ch_hale     8 believers   5 wrong   (truth is now 0 — he quit)
ch_maya works_for ch_tovin    2 believers   0 wrong
```

**23 belief rows disagree with `truth`** — all `works_for`. That is the design working:
somebody quit in a room, the room learned it, and everybody else in the village still
thinks he has the job. Nobody can correct them, because nobody can tell them (§4).

Skimming, with its 0.34 chance, ranges from 0 believers (`ch_sela`) to 9 (`ch_maya`).

### 1c. Theft — a probabilistic witness roll

`src/world/engine.ts:4267-4277`

```
const here = world.charactersAt(place.id).filter((c) => c.id !== actor.id);
const evidence = evidenceLeft(place.kind, world.time().phase, here.length, false);
...
const witnesses = here.filter(() => world.rng.chance(evidence));
const seen = witnesses.length > 0;
```

Witnesses get a `suspicions` row (`engine.ts:4286`); the **victim** gets a `sawThat`
that names the thief only if `seen` (`engine.ts:4293`):

```
sawThat(world, victim.id, 'stole', seen ? actor.id : victimId, good, seen ? 1 : 0);
```

Assault-robbery is unconditional — the whole room sees it (`engine.ts:2095-2098`).

40 thefts produced 159 suspicion rows across 24 holders and 31 `stole` beliefs across
6 holders. Real, and properly stingy.

### 1d. Events — a pull, and only for the HTTP client

`World.emit` (`src/world/engine.ts:599-644`) writes an `events` row with a `place_id`,
a `visibility` and a salience, and records **nothing about who perceived it**. Perception
is a pull, performed by `observe()`:

`src/world/perception.ts:226-230`

```
const events = world
  .recentEventsAt(place.id, Math.max(0, world.tick - RECENT_WINDOW))
  ...
  .filter((e) => e.visibility !== 'private' || e.actorId === self.id)
```

`recentEventsAt` (`engine.ts:710-720`) filters by `place_id` and `visibility != 'private'`.
`RECENT_WINDOW = 4` — one world day.

**`observe()` has exactly one caller in the repository:** `src/adapter/server.ts:1012`,
i.e. `/api/observe`. Native cognition never observes. `src/agent/native.ts` imports no
perception function; it reads the database directly through `beliefs.ts`,
`relationships.ts`, `employment.ts` and so on. So for a native-only run **there is no
event perception at all** — events exist, and no native mind ever looks at one.

### 1e. One leak in the invariant

`isUnwitnessed` (`src/world/retreat.ts:215`) — the "shelter" that hides a scene — is
applied in **one branch of one file**, `perception.ts:196`, deliberately
(`retreat.ts:210-214`). But `witnessPlace` (`tick.ts:154`) sweeps *all* places, and
`publish` (`engine.ts:1125`) reads `charactersAt` with no retreat check. A social fact
committed inside a retreat therefore **still writes witnessed beliefs into every mind
standing there**; only the player's screen is blanked. The rule is enforced at the
rendering boundary, not at the belief boundary.

---

## 2. What a belief is today

### Schema — `src/core/db.ts:205-216`

```
CREATE TABLE IF NOT EXISTS beliefs (
  character_id        TEXT NOT NULL,
  proposition_id      TEXT NOT NULL,
  value               REAL NOT NULL,
  error               REAL NOT NULL DEFAULT 0,
  confidence          REAL NOT NULL DEFAULT 0.5,
  source              TEXT NOT NULL,
  source_character_id TEXT,
  updated_tick        INTEGER NOT NULL,
  PRIMARY KEY (character_id, proposition_id)
);
```

`BELIEF_SOURCES` (`src/core/types.ts:370`) declares five kinds:
`witnessed | told | inferred | rumor | seeded`.

### Writers — four functions, four sources in theory, two in practice

| Function | file:line | source written | callers |
| --- | --- | --- | --- |
| `witness` | `beliefs.ts:42` | `witnessed` | `witnessPlace`, `believedStock` |
| `witnessPlace` | `beliefs.ts:63` | `witnessed` | `tick.ts:154` (every phase, every place) |
| `sawThat` | `beliefs.ts:213` | `witnessed` | `engine.ts:1128, 1396, 2097, 4293`; `tick.ts:679` |
| `toldAbout` | `beliefs.ts:124` | `told` | **none — zero callers in the repo** |
| `heardThat` | `beliefs.ts:242` | `told` | `engine.ts:2145` (the `gossip` handler, only) |

`inferred`, `rumor` and `seeded` have **no writer at all** for beliefs.

### Readers — and what a belief actually changes

| Reader | file:line | Effect |
| --- | --- | --- |
| `believedStock` / `plannedStock` | `beliefs.ts:84, 114` | native buy/sell/move scoring — `native.ts:521, 859, 1311, 1470, 1665, 2254` |
| `whatTheyThink` | `beliefs.ts:280` | one call: `engine.ts:4498`, whether an accuser genuinely believes it |
| `socialKnowledge` | `beliefs.ts:314` | three call sites: `perception.ts:605` (gates the `gossip` verb), `speech.ts:187` (LLM dossier), `engine.ts:2139` (gossip handler validation) |
| `delusion` | `beliefs.ts:163` | metrics only |

**The load-bearing conclusion: social beliefs change nothing.** `works_for`, `stole` and
`skimmed` beliefs — the only social beliefs that exist — feed only `socialKnowledge`,
and all three of its consumers are dead in a native run: `perception.ts:605` is reached
only through `/api/observe`, `speech.ts:187` requires an LLM, and `engine.ts:2139`
requires a `gossip` intent nobody issues. `accuse` reads a belief but is never proposed
by native cognition either (its 10 `Accused` events came from the bailiff's investigation
path, `tick.ts:678-690`). Social beliefs are, today, **write-only**.

### "713 of 713 witnessed" — confirmed, on my own run

```
beliefs                           645
beliefs by source                 witnessed: 645   (told: 0)
beliefs with source_character_id    0
claims                              0
```

Different seed, same shape: **645/645 witnessed, 0 told, 0 claims.**

By proposition kind:

```
has_stock  witnessed 454   (36 propositions, 34 holders)
works_for  witnessed 130   (20 propositions)
stole      witnessed  31   (27 propositions)
skimmed    witnessed  30   (13 propositions)
```

`socialKnowledge` whitelists seven kinds (`beliefs.ts:319`):
`works_for, stole, skimmed, owes, took_bribe, courting, lied_to`.
Only **three** ever get a belief written. `owes` is `setTruth`-only
(`engine.ts:4383, 4407, 4472`); `took_bribe` is `setTruth`-only (`engine.ts:4575`);
`courting` and `lied_to` have no writer of any kind. And `unfaithful` — the exact
"Václav is cheating on Marie" case — **is not on the whitelist at all** (§4a).

`truth` for comparison: 97 rows over 6 kinds, incl. 31 `wants_office` and 8 `starving`
that **no belief ever mirrors**. Nobody in the village can know who is hungry or who
wants the bailiff's chair.

---

## 3. The `claims` table

### What it was designed for

`src/core/db.ts:218-226`

```
CREATE TABLE IF NOT EXISTS claims (
  id             TEXT PRIMARY KEY,
  proposition_id TEXT NOT NULL,
  value          REAL NOT NULL,
  asserted_by    TEXT NOT NULL,
  deceptive      INTEGER NOT NULL DEFAULT 0,
  hops           INTEGER NOT NULL DEFAULT 0,
  created_tick   INTEGER NOT NULL
);
```

Typed as `Claim` in `src/core/types.ts:389-398`. ADR-0002 states the intent plainly:

> A `Claim` can assert a value its speaker does not believe, and it can travel with a
> hop count, degrading as it goes.
> …
> `beliefs` and `claims` are defined, typed and indexed, but nothing writes to them, so
> rumour propagation and deception are specified and not implemented.

(The ADR is now half stale: `beliefs` *is* written. `claims` is not.)

The seam is already cut for it: `messages.claim_id` (`db.ts:438`) exists, and
`perception.ts:244-259` reads it into `Observation.heard[].claimId`.

### Who writes it — nobody

```
grep -rn "INSERT INTO claims" src/   →  no matches
grep -rn "claim_id"          src/   →  6 INSERTs, all hardcoded NULL
```

`engine.ts:1463`, `engine.ts:3492`, `engine.ts:3589`, `server.ts:1432`,
`onboarding.ts:168, 266` — every one writes `..., claim_id, ...) VALUES (?, ?, ?, ?, ?, NULL, ...)`.
Run confirms: `claims = 0`, `messages = 782`, `messages with claim_id = 0`.

### Is it empty because nothing writes, or because nothing triggers what writes?

**Because nothing writes.** This is a stronger negative than the gossip case. There is
no dead-but-complete claim writer waiting for a caller; there is no code that constructs
a `Claim` at all. The `hops` column is acknowledged as unreachable in a code comment,
`src/agent/voice.ts:1024-1032`:

> A proper hop count lives on `Claim`, and `claims` still has no writer, so there is
> nothing yet to read. Confidence is the honest proxy … When `claims` gains a writer
> this should read `hops` and this function should go.

And `deceptive` has no possible writer either: there is no `lie` verb in the grammar
(`src/world/grammar.ts` has `gossip`, `promise`, `threaten`, `bribe`, `accuse` — no lie),
and the `gossip` handler explicitly refuses to carry anything the speaker does not hold
(`engine.ts:2136-2142`): *"you can lie, but `lie` is a different act"* — an act that does
not exist.

---

## 4. The gossip machinery — the exact verdict

The prior audit said the `gossip` handler, `heardThat`, `toldAbout` and `voiceRumour`
are all "COMPLETE and UNREACHABLE". **Three of four are right; one is wrong in an
important way.** Item by item.

### 4a. `gossip` handler — COMPLETE, WORKS, has no caller

`src/world/engine.ts:2131-2171`. Full mechanism present: it validates the speaker
actually holds the proposition (`socialKnowledge(..., 40).find(...)`, line 2139), reads
the **listener's** trust in the speaker (line 2144), calls `heardThat` (2145), emits a
`Gossiped` event carrying `{proposition, landed, confidence}` (2155-2168), and runs
`react()` (2169).

**Proof it works** — probe against a copy of the run DB, driving `execute()` directly:

```
speaker Hale Dorn ch_hale at pl_church knows 5 [works_for:ch_sela:ch_hale conf=1, ...]
listener Dren Coll ch_dren at pl_church
availableActions(speaker) includes gossip? true
listener belief BEFORE: null
execute(gossip) => {"ok":true,"eventId":"ev_004er","textKey":"ev.gossipWorksFor", ...}
listener belief AFTER: { kind:'works_for', subject:'ch_sela', object:'ch_hale',
                         value:1, confidence:0.2, source:'told',
                         sourceCharacterId:'ch_hale', updatedTick:240 }
Gossiped events now: 1
claims rows now: 0
```

One call produced the first `told` belief this codebase has ever written and the first
`Gossiped` event. The handler is not a stub. It is finished code with no caller.

**What stands between it and firing — exactly one thing.**

`src/agent/native.ts` never proposes the act. The full list of act types the native mind
can emit (extracted from every `type: '…'` in `candidates()`) is 39 verbs — `move`,
`work`, `speak`, `eat`, `buy`, `sell`, `gift`, `steal`, `court`, `flirt`, `proposition`,
`hire`, `quit`, `lend`, `levy_tax`, … — and **`gossip` is not among them**. Neither is
`accuse` nor `ask_about`. The run confirms it: `gossip` intents = 0 out of 5398.

The verb *is* fully wired for a **human or external** mind:
- grammar entry `src/world/grammar.ts:181` — `{ type: 'gossip', duration: 0, params: [C('to'), T('about')], visibility: 'local', weight: 0.28, requiresCoPresence: true }`
- offered by `availableActions`, `src/world/perception.ts:603-605`:
  ```
  if (others.length > 0 && socialKnowledge(world, self.id, 1).length > 0) add('gossip');
  ```
- localised in three languages (`i18n/index.ts:354, 564-565, 612`).

So the blocking chain is: **native minds never propose it → the only path is a human
clicking the button at `/api/observe` → in a headless or unattended world, nothing
gossips, ever.** 34 characters hold gossipable beliefs; none of them can act on that.

**A second, quieter blocker for the whole chain of kinds.** `socialKnowledge`
(`beliefs.ts:319`) whitelists seven proposition kinds and `unfaithful` is not one of
them. Probe:

```
after writing an unfaithful belief, socialKnowledge kinds: ['works_for','stole','skimmed']
contains unfaithful? false
```

So even if native minds gossiped tomorrow, the single most story-shaped fact in the
world — who is sleeping with whom — **could not be passed on**, and the gossip handler
would answer `nothing_to_tell`.

### 4b. `heardThat` — COMPLETE, WORKS, one caller, which is itself unreachable

`src/agent/beliefs.ts:242-277`. Reachable in principle (called at `engine.ts:2145`),
unreachable in practice for the reason above. Its logic:

```
const credence = clamp01(0.2 + trustInSpeaker * 0.55);
const existing = ...
// Hearsay never overwrites something you saw yourself.
if (existing && existing.confidence >= credence) return false;
```

Two consequences worth naming:

1. **Credence depends only on the listener's trust in the speaker.** The *speaker's own*
   confidence is passed in (`held.confidence`) and then thrown away. See §5.
2. The `>=` guard means a listener who already holds the fact at `told` strength (0.2)
   rejects any further retelling at the same trust level. Corroboration is impossible:
   hearing the same thing from three people leaves you exactly as sure as hearing it once.

### 4c. `toldAbout` — COMPLETE and GENUINELY DEAD

`src/agent/beliefs.ts:124-160`. The stock-knowledge twin of `heardThat` — "the baker has
four loaves" — with its own credence formula (`0.25 + speakerTrust * 0.5`) and error band
of 2. **Zero callers anywhere in `src/` or `test/`.** Documented in
`docs/ARCHITECTURE.md:140-142` as if it were live. This is the strongest form of the
prior audit's claim and it holds: dead code, no seam, no caller, described in the docs as
working.

### 4d. `voiceRumour` — the prior audit is WRONG. It is reachable.

`src/agent/voice.ts:760-815`. There **is** a live path:

```
server.ts:420   warmVoices(world, loc, { sinceTick: before, actBudget: …, placeBudget: … })
voice.ts:1171     const key = voiceKeyForEvent(ev, locale);
voice.ts:1178     void begin(key, () => voiceForEvent(world, ev, locale, 'ambient'));
voice.ts:1041     if (ev.type === 'Gossiped') → rumourVoiceKey(...)
voice.ts:1058-1067  if (ev.type === 'Gossiped') → voiceRumour(...)
```

`warmVoices` is called from the server's tick loop (`server.ts:420`) over
`events WHERE tick >= … AND salience >= 0.2`. And `voiceRumour` degrades gracefully
without a model — `ask()` returns null when no provider is configured
(`src/agent/llm.ts:344-349`) and `voiceRumour:811` falls back to the deterministic
templates `vc.rumour.fresh / hearsay / thirdhand` (`src/i18n/voice-strings.ts:159-162`).

So the precise statement is: **`voiceRumour` is complete and correctly wired; the only
thing missing is a `Gossiped` event, of which the world has produced zero.** It is
blocked by 4a, not by itself. (`voiceForEvent` and `voiceKeyForEvent` are not imported by
`server.ts:70-78` directly — they are reached *through* `warmVoices`, which is imported.)

The one real defect: `hopsFromConfidence` (`voice.ts:1033-1037`) maps confidence 0.2 →
**3 hops**. Every first retelling in this world lands at exactly 0.2 (trust starts at 0),
so the very first person you tell something already hears it phrased as
*"Somebody heard it from somebody"*. Fresh news is rendered as third-hand from hop one.

### 4e. Four more things that call themselves gossip and are not

**1. `applyConsequences` case `'gossip'`** (`engine.ts:1394-1398`) — the infidelity
witness path. Two bugs:

- `relationships.ts:2236` emits `{ kind: 'gossip', teller: id, about: [a.id, b.id], strength }` —
  `about` is an **array**. The handler does
  `sawThat(world, teller, 'unfaithful', String(c.about ?? ''), …)`, and `String([a,b])` is
  `"ch_hale,ch_dren"` (probe-verified). The belief's subject is a comma-joined pair, so
  `world.character(subject)` returns null and the row is unreadable downstream.
- The kind is `unfaithful`, which `socialKnowledge` does not whitelist (§4a), so it could
  never be gossiped even if the subject were correct.

**2. `case 'infidelity'`** (`engine.ts:1392`):

```
if (c.known) publish(world, 'unfaithful', String(c.unfaithful ?? ''), null, 1, eventId);
```

`publish`'s sixth parameter is `placeId` (`engine.ts:1120`) and it is handed an **event
id**. `charactersAt(eventId)` matches nothing — probe: `charactersAt(<an event id>) => 0`.
So the loop body never runs and **no one ever witnesses a known infidelity.** The call
also passes `'unfaithful'` where the parameter type is `'works_for' | 'skimmed' | 'stole'`.

Why neither is caught: `package.json` has **no `typecheck` script and no `typescript`
dependency** (`npx tsc` fails: "This is not the tsc command you are looking for"). The
project runs `.ts` through Node's type stripping, so declared types are documentation,
not a gate. There is also no test file covering beliefs, claims or gossip — 22 test
files, none of them.

**3. `rumours` table / `spinARumour`** (`src/llm/qwen.ts:141-194`, called from
`src/serve.ts:103` on a 60-second timer) — a **presentation-layer** artifact. It picks a
loud public event, asks Qwen for one biased sentence, and stores it 1:1 against the event
id. It writes no belief, has no recipient, does not travel, and requires `QWEN_BASE_URL`.
It is decoration over the event log, correctly labelled as such in `serve.ts:96-101`. It
is not the rumour system. (It is also not in `db.ts`'s schema — created lazily by
`ensureRumourTable`.)

**4. `ask_about`** (`engine.ts:4160-4202`) — the obvious "ask someone what they know"
verb. It emits an `Asked` event and a `Reacted` reply carrying an **impression key**
(`impressionKey(relTo, …)`, line 4184). It writes **no belief**. Asking somebody about
somebody transfers nothing. It is also not proposed by native cognition.

**And: speech carries nothing.** All 782 `messages` rows in the run have **empty text**
(`text = ''` in 782 of 782), because `native.ts:1712` proposes `speak` with
`params: { to: o.id, register, text: '' }`. Without an LLM, conversation in this village
is 782 rows of silence.

---

## 5. Distortion — there is none

**No mechanism exists by which a statement changes as it is retold.** Verified in two
ways.

*By code.* `heardThat` (`beliefs.ts:242-277`) writes `value` through **verbatim**:

```
run(world.db, `INSERT INTO beliefs (…) VALUES (?, ?, ?, 0.2, ?, 'told', ?, ?) …`,
    listenerId, propositionId, value, credence, speakerId, world.tick, …)
```

`propositionId` is passed unchanged, so the *content* cannot drift; `value` is copied, so
the *degree* cannot drift; and `credence = 0.2 + trustInSpeaker * 0.55` is computed from
the listener's trust **alone** — the speaker's own confidence (`held.confidence`, read at
`engine.ts:2145`) is handed in and discarded. Nothing anywhere decrements a hop count,
because nothing writes one.

*By experiment.* Probe, two hops, on the run database:

```
hop 1: Hale Dorn -> Dren Coll   →  value 1, confidence 0.2, source 'told', from ch_hale
hop 2: Dren Coll -> Bralt Ose   →  value 1, confidence 0.2, source 'told', from ch_dren
hop-1 value vs hop-2 value: identical? true
```

A fact three mouths deep is exactly as strong and exactly as accurate as a fact one mouth
deep. The chain *does* propagate — `socialKnowledge` does not filter by source, so a
`told` belief can itself be retold — but it propagates **losslessly**. That is the
opposite of the design.

### The smallest honest distortion, given the tables that exist

No schema change is required for the first two; the third needs one column.

1. **Confidence must compound.** In `heardThat`, take the speaker's own confidence as a
   ceiling:
   ```
   const credence = clamp01((0.2 + trustInSpeaker * 0.55) * speakerConfidence);
   ```
   `held.confidence` is already read at the only call site (`engine.ts:2145`). One
   parameter, one multiplication. Hop 1 → 0.2, hop 2 → 0.04, hop 3 → below the
   `guess` threshold. Rumour now dies of its own distance, which is what makes distance
   matter.

2. **Value must drift toward the extreme.** These are 0/1 social facts, so drift means
   *hardening*: a hedged report becomes a certainty. In `heardThat`, push `value` away
   from 0.5 by a small amount scaled by how far the credence has fallen. "I saw Václav in
   the evening with Anna" (value 0.5, `courting`) becomes "Václav is cheating on his wife"
   (value 1.0, `unfaithful`) after two mouths. This is the owner's own example, expressible
   entirely in the existing `value REAL` column — but only once `unfaithful` and `courting`
   can be carried at all (§4a).

3. **Hops must be recorded.** `beliefs` has no hop column and `claims` — which has one —
   has no writer. The minimum is: add `hops INTEGER NOT NULL DEFAULT 0` to `beliefs` via
   `ADDED_COLUMNS` (`db.ts:500`), set it to `speakerHops + 1` in `heardThat`, and delete
   `hopsFromConfidence` (`voice.ts:1033`), whose own comment already asks for exactly this.
   That alone fixes the "first retelling reads as third-hand" defect in §4d.

---

## 6. What a claim would need to become central

Against the tables and code that already exist. Four things must be true.

### 6a. Something must write a claim

**File: `src/world/engine.ts`, the `gossip` handler at 2131.** It already has every
ingredient — speaker, listener, proposition, value, the speaker's confidence, the
listener's trust. Insert one row before `heardThat`:

```
INSERT INTO claims (id, proposition_id, value, asserted_by, deceptive, hops, created_tick)
```

`deceptive` becomes writable the moment a `lie` verb exists next to `gossip` in
`src/world/grammar.ts:181` — a verb that asserts a value the speaker's own belief
contradicts. `hops` = the speaker's belief hops + 1 (§5.3).

Then set `messages.claim_id` at the message-insert sites (`engine.ts:3492`,
`engine.ts:3589`, `server.ts:1432`) instead of hardcoding `NULL`. `perception.ts:259`
already surfaces `claimId` to the client; nothing else needs touching on the read side.

**Second writer, cheaper and more important: the world must claim things at people.**
`publish` (`engine.ts:1114`) currently writes a *belief* into every bystander. That is the
line where a witnessed fact should also become a claim with `hops = 0, asserted_by = the
witness` — which gives every witness something to carry and to quote, instead of a private
note nobody can attribute.

### 6b. Something must turn a claim into a belief

**Already written and already correct: `heardThat` (`src/agent/beliefs.ts:242`).** It
needs two edits: take the speaker's confidence and hop count as inputs (§5), and relax
the `>=` guard to `>` so corroboration can accumulate. That is the whole of the
claim→belief edge.

### 6c. Something must make a belief drive an action

This is the largest gap and the least discussed. Today only `has_stock` beliefs reach a
decision. Three surgical changes, all in `src/agent/native.ts`:

- **Propose `gossip`.** One `out.push({ type: 'gossip', params: { to, about }, … })` in
  the per-other-person block around `native.ts:1710` (where `speak` is proposed), scored
  from the belief's emotional relevance — for which the existing proxies are the
  proposition's kind/salience and the teller's `curiosity` / `socialOpenness`
  sensitivities, which `relationships.ts:2228-2234` already uses to decide who carries a
  story.
- **Let social beliefs affect scoring.** `hire` should read a `stole` or `skimmed` belief
  about the candidate; `lend` should read `owes`. `crime.ts:132-136` claims suspicion "is
  what a hiring or a loan actually gets decided on" — it is not: `suspicionAgainst`
  (`crime.ts:155`) has **no caller outside `crime.ts` itself**. Wiring it into `hire` and
  `lend` is a few lines and makes reputation cost money.
- **Propose `accuse`.** Native minds hold 159 suspicions and never accuse; only the
  bailiff's investigation path (`tick.ts:661-690`) ever does.

### 6d. The invariant must be kept

The claim layer does not endanger `truth` — it strengthens the separation, because a
claim is by construction *someone's assertion*. Two rules to hold:

- **`claims` is a belief-layer table, and no handler may read `truth` to fill one.** The
  `gossip` handler already models this correctly: it reads `socialKnowledge` (belief), not
  `world.truth()`. Keep it. The two declared exceptions in ADR-0002 (`accuse` adjudicating
  at `engine.ts:4498`, `wants_office` at `native.ts:2085`) stay declared exceptions.
- **Close the retreat leak (§1e).** If a place is `isUnwitnessed`, `publish` and
  `witnessPlace` should skip it, not just `observe`. Otherwise "the world does not
  volunteer" is true of the screen and false of the database — and the moment claims exist,
  a fact witnessed in a sealed room becomes a claim that can be told, which is exactly the
  case the retreat was built to prevent.

**Whitelist, finally.** `socialKnowledge` (`beliefs.ts:319`) is the true gate on what can
travel. It must gain `unfaithful` and `courting` — and the two bugs in `engine.ts:1392`
and `engine.ts:1396` must be fixed — or the village will never be able to say the one
thing the whole design was described by.

---

## Summary (12 lines)

1. **Witness model, line 1.** Four channels: `witnessPlace` sweeps every place every phase (`tick.ts:154`); `publish` writes a belief to whoever stands in the room at commit time (`engine.ts:1114-1131`); theft rolls `rng.chance(evidence)` per bystander (`engine.ts:4276`); events are a pull, `recentEventsAt` filtered by place and visibility (`engine.ts:710`).
2. **Witness model, line 2.** The constraint is **real, not accidental** — a `works_for` fact is held by 2 to 16 of 34 people, 23 belief rows disagree with `truth`, stock beliefs run up to 237 ticks stale — but `observe()` has one caller (`server.ts:1012`), so native minds never perceive events at all, and the retreat rule is enforced only at the screen (`perception.ts:196`), never at `publish`.
3. **Belief state, line 1.** A belief is `(character, proposition, value, error, confidence, source, source_character_id, updated_tick)`; five sources are declared, **two are ever written**, and on my own 60-day seed-777 run the figure is **645 of 645 `witnessed`, 0 `told`, 0 rows with a `source_character_id`** — the 713/713 finding confirmed.
4. **Belief state, line 2.** Only `has_stock` beliefs change a native decision (`plannedStock`, six call sites in `native.ts`); the three social kinds that exist — `works_for`, `stole`, `skimmed` — feed only `socialKnowledge`, whose every consumer is dead in a native run, so social belief is **write-only**. Four of `socialKnowledge`'s seven whitelisted kinds have no writer, and `unfaithful` is not whitelisted at all.
5. **Belief state, line 3.** `claims` is empty because **nothing writes it** — no `INSERT INTO claims` exists anywhere, all six `messages` inserts hardcode `claim_id = NULL`, and `deceptive` has no possible writer because there is no `lie` verb. This is not a dormant writer; it is an absent one, as `voice.ts:1027` and ADR-0002 both admit.
6. **Gossip blocker 1.** The `gossip` handler (`engine.ts:2131-2171`) is **complete and works** — my probe drove it through `execute()` and it produced the first `told` belief and first `Gossiped` event this codebase has ever made — but `src/agent/native.ts` proposes 39 act types and `gossip` is not one of them, so 0 of 5398 intents were gossip.
7. **Gossip blocker 2.** The only live path to the verb is a human clicking it via `availableActions` (`perception.ts:605`) behind `/api/observe`, so a headless world can never gossip; and even then `socialKnowledge`'s kind whitelist (`beliefs.ts:319`) excludes `unfaithful`, so the infidelity story could not be carried anyway — while `toldAbout` (`beliefs.ts:124`), the stock-rumour twin, has **zero callers anywhere** and is described as live in `docs/ARCHITECTURE.md:140`.
8. **Gossip blocker 3.** The prior audit is **wrong about `voiceRumour`**: it is reachable via `server.ts:420 → warmVoices → voiceKeyForEvent → voiceForEvent` and falls back to deterministic templates without a model — it is starved only of a `Gossiped` event. The real defects there are `hopsFromConfidence` rendering every first retelling as third-hand (`voice.ts:1033`), plus two unguarded bugs in the infidelity path: `publish(..., eventId)` in the `placeId` slot (`engine.ts:1392`, probe: `charactersAt(<event id>) => 0`) and `String([a,b])` producing a comma-joined subject id (`engine.ts:1396`) — neither caught, because the project ships no `tsc` and no test touching beliefs.
9. **Distortion.** None. `heardThat` copies `value` and `propositionId` verbatim and computes credence from the listener's trust alone, discarding the speaker's confidence; my two-hop probe produced identical value and identical confidence 0.2 at both hops. Nothing decays, nothing drifts, nothing counts hops.
10. **For a rumour to travel and distort — thing 1 of 4.** Native cognition must propose `gossip` (one `out.push` beside `speak` at `native.ts:1710`), and `socialKnowledge` (`beliefs.ts:319`) must whitelist `unfaithful` and `courting` with the two write-path bugs fixed.
11. **Things 2 and 3 of 4.** The `gossip` handler (`engine.ts:2131`) must write a `claims` row and stamp `messages.claim_id`; and `heardThat` (`beliefs.ts:242`) must multiply credence by the speaker's confidence, harden `value` away from 0.5 as credence falls, and carry a `hops` column added to `beliefs` through `ADDED_COLUMNS` (`db.ts:500`) — after which `hopsFromConfidence` is deleted.
12. **Thing 4 of 4.** A belief must be able to change an outcome, or none of it matters: wire `suspicionAgainst` (`crime.ts:155`, currently called only inside its own file despite the comment at `crime.ts:135`) and the `stole`/`skimmed`/`owes` beliefs into `hire` and `lend` scoring, and close the retreat leak in `publish`/`witnessPlace` so "World owns reality, agents own experience" holds at the belief boundary and not only at the screen.
