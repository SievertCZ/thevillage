# SYNTHESIS — one social simulation system

From six architecture reports (arch-01..06) + direct re-measurement of the tree at
`C:\Users\Jan\PhpstormProjects\Living Village`. Where reports disagreed, I re-checked the code
or the data myself; every adjudication is marked. Builds on today's two fixes (gift→`nourish()`
at `engine.ts:1195/3454`; infidelity `publish` now targets the place, `engine.ts:1406`) — those
are done, not re-proposed.

---

## 1. Where the loop breaks — the one page

`CHARACTER → DESIRE → ACTION → WITNESS → CLAIM → BELIEF → RELATIONSHIP → REACTION → CONSEQUENCE → MEMORY → new DESIRE`

| # | Station | Verdict | One line of evidence |
|---|---------|---------|----------------------|
| 1 | CHARACTER | **THIN** | 6 nature cards, 34 people, 6 distinct sensitivity blobs; `native.ts` contains **zero** reads of `nature` or `sensitivities` (verified: grep = 0 in 2734 lines) — temperament changes no decision; and `driftMotivation` (`native.ts:2595-2604`, verified: −12%/hungry day vs +0.012/fed day) collapses ~everyone to SURVIVAL ≈ 0.9 by week two. No values, fears, secrets, or boundaries exist anywhere. |
| 2 | DESIRE | **ABSENT** | `goals` table (`db.ts:304`): **0 writers, 0 readers, 0 rows** (verified by grep); `justification.goalId` hard-coded `null` at `native.ts:2497,2685` — 100% of ~4964 intents. A want is a per-tick argmax term with no duration, no target, no object. |
| 3 | ACTION | **WORKS** | 63-verb grammar, engine-side validation, ~4300 accepted acts per 45-day run at 86% acceptance. Caveat: natives reach only 28 of 63 verbs; `gossip`, `promise`, `invite`, `accuse`, `threaten`, `teach` have **no candidate generator** — player-only or dead. |
| 4 | WITNESS | **WORKS** | `publish` (`engine.ts:1114`) writes beliefs only to `charactersAt(place)`; a `works_for` fact is held by 2–16 of 34 people and **23 belief rows disagree with truth** — the constraint is real. One leak: `isUnwitnessed` retreats are blanked at the screen (`perception.ts:196`) but not at `publish`/`witnessPlace`. |
| 5 | CLAIM | **ABSENT** | `claims`: no `INSERT INTO claims` anywhere (verified); all 6 `messages` inserts hard-code `claim_id = NULL`; no `lie` verb in the grammar (verified). The `gossip` handler (`engine.ts:2131`) is **finished and probe-proven** — it produced the first `told` belief this codebase ever wrote — but `native.ts` never proposes it, so 0 of 5398 intents were gossip. |
| 6 | BELIEF | **THIN** | 645/645 (one run) and 713/713 (another) beliefs are `witnessed`; `told/inferred/rumor/seeded` never written in a native run. `heardThat` copies `value` and confidence **verbatim** — zero distortion, corroboration impossible (`>=` guard). `socialKnowledge` whitelist (`beliefs.ts` — verified in current tree) still excludes `unfaithful` and `courting`: the one fact the design is named after cannot travel. Only `has_stock` beliefs ever change a decision; social beliefs are write-only. |
| 7 | RELATIONSHIP | **THIN** | arch-02 says "all 8 dimensions actively used, no dimension is decoration." **Re-measured against `data/long.sqlite` (tick 231, 926 pairs), it is true at the write layer and false in behaviour**: nonzero — familiarity 100%, affection 99.4%, trust 84.7%, respect 84.3%, fear 10.9%, obligation 1.8%, rivalry 0.4%, desire 0.3%; and past |0.2| — familiarity 757 pairs, trust 131, respect 66, **affection 2, fear 7, obligation 4, rivalry 2, desire 2**. The village lives on familiarity plus weak trust. Five dimensions exist in code and barely exist in anyone's life, because the acts that write them (threaten, betrayal, debt, courting) almost never fire — see stations 2, 3, 5. |
| 8 | REACTION | **THIN** | `react()` + `feelingDelta` (26 stimuli, `relationships.ts:347-549`) are well-built and tuned. But `reactiveIntent` (`native.ts:2682`) answers only `threaten/accuse/steal` — none of which fired in 60 days — and a belief *arriving* triggers no feeling at all: learning your spouse is unfaithful moves nothing. |
| 9 | CONSEQUENCE | **THIN** | Votes are genuinely scored from trust/affection/fear/standing (`native.ts:1541`) — the consequence lane exists. But a promise has no due time, no check, no cost (handler `engine.ts:4587-4607` = event + one memory row, ever read by nothing); `promiseKept/Broken` deltas are wired only to wages and debt; `Invited` is a dead constant (verified: 2 lines in `perception.ts`, no verb, no handler); 27 election candidates performed **zero campaigning acts**. `leverageOver` imported by no `src/` file (verified). |
| 10 | MEMORY → new DESIRE | **BROKEN** | `recallAbout` is called at `native.ts:2495` **after** `ranked[0]` is chosen — memory decorates a decision it did not influence. No memory of any kind ever moves a score. The loop's return edge does not exist, so nothing that happens today changes what anyone wants tomorrow. |

**Reading:** the ENGINE half (action, witness, physics, elections, the relationship write-machinery)
works. The SOCIAL half — desire that persists, information that travels, beliefs that cost, futures
that bind — is a set of finished parts with the wires between them missing. Almost every gap is a
wiring gap, not a design gap: the gossip handler, `heardThat`, `voiceRumour`, the goals table,
`promiseKept/Broken`, `messages.deliver_tick`, `nextRung` disclosure all exist and are correct.

**Adjudications between reports** (each re-checked in the tree):
- arch-02 vs the measurement: measurement wins (table above). The vector is healthy code and unhealthy behaviour.
- arch-03 vs the earlier audit on `voiceRumour`: arch-03 is right — it is fully wired via `warmVoices` and falls back to deterministic templates with no model; it is starved only of a `Gossiped` event.
- arch-05 vs arch-06 on speakBack persistence: **arch-05 is right** — verified `server.ts:1430-1441` inserts the model's reply into `messages` and emits a `Said` event *today*, no Qwen involved. Model words are already durable world record. That is acceptable (words are words) but it raises the stakes on the dossier fixes in step 7.
- arch-01 says 4964 intents, arch-04 says 4118 — different runs, same fact: `goalId: null` in 100%.
- Still broken despite today's infidelity fix (verified in current tree): `engine.ts:1412` does `String(c.about ?? '')` on an `about: [ID, ID]` array (`relationships.ts:2236`) — a comma-joined, unreadable belief subject; and `unfaithful`/`courting` are still absent from the `socialKnowledge` whitelist.

---

## 2. The vertical slice

**Acceptance test (the owner's scenario, nobody authors it):** Marie is restless and ambitious;
her husband stands for office; she invites the player to the inn; he comes; Josef sees them;
Josef tells Václav; Václav's trust falls; Tomáš uses it in the election.

Seven steps. Each leaves the game running and slightly better; the test passes after step 6.
Everything through step 6 is deterministic engine work — no LLM, no money, runs headless.

### Step 1 — Give the village a mouth (S)
**What:** Native minds propose `gossip`; the story-shaped facts become carryable; the one
remaining infidelity bug dies.
**Where:** (a) one candidate generator in `candidates()` beside `speak` (`native.ts:1711`),
scored from the teller's `curiosity`/`socialOpenness` sensitivities and rivalry/affection toward
the subject — the exact formula already exists at `relationships.ts:2228-2234`; damp with
`recentActs`. (b) add `unfaithful`,`courting` to the `socialKnowledge` kind list (`beliefs.ts`,
the `p.kind IN (...)` clause). (c) fix `engine.ts:1412`: `c.about` is `[a, b]` — write one
`sawThat` per pair member (or subject = the married party), not `String([a,b])`.
**New vs wiring:** ~15 lines new (the generator); the handler, `heardThat`, the `Gossiped`
event, `voiceRumour` and its i18n templates are finished and probe-proven.
**Unlocks:** the CLAIM station goes from ABSENT to live; `told` beliefs exist; `voiceRumour`
starts rendering (template fallback, no model needed); secrets, reputation and the election
swing all acquire a transmission medium. This is also the **first read of `sensitivities` by
cognition ever** — temperament starts mattering.

### Step 2 — Stop erasing personality (S)
**What:** Fix `driftMotivation` asymmetry and its reserve reading.
**Where:** `native.ts:2595-2604` — hungry days drain 12% of every other motivation *per day,
compounding*; fed days return 0.012 absolute into only 3 of 8 axes; KIN/FAITH/VENGEANCE/
INTIMACY/POWER have no path back. Make recovery symmetric-ish and spread across all axes; and
make `starvationOf`'s reserve count convertible stores (arch-04: the richest man in the village
holds 226 day-meals of grain and reads as starving, STATUS 0.004).
**New vs wiring:** pure tuning of an existing function, ~10 lines.
**Unlocks:** Marie can *stay* "restless and ambitious" past week two. The caste ladder,
`urgeToRise`, elections-as-motive, and every `motivation:*` candidate branch switch back on.
Without this, step 6 produces a Marie who wants nothing but bread.

### Step 3 — Rumour distorts and dies of distance (S)
**What:** Three edits to `heardThat` (`beliefs.ts:242`): multiply credence by the speaker's own
confidence (already passed in and discarded at `engine.ts:2145`); harden `value` away from 0.5
as credence falls ("seen with Anna in the evening" → "cheating, apparently"); add
`hops INTEGER DEFAULT 0` to `beliefs` via `ADDED_COLUMNS` (`db.ts:500`), set `speakerHops + 1`,
and delete `hopsFromConfidence` (`voice.ts:1033` — its own comment requests this). Relax the
`>=` guard to `>` so corroboration accumulates.
**New vs wiring:** one column, ~10 lines.
**Unlocks:** principle 5 (information distorts as it travels) and the fresh-news-reads-as-
third-hand defect; rumours now weaken over hops instead of propagating losslessly.

### Step 4 — A claim is someone's assertion (S)
**What:** The `gossip` handler (`engine.ts:2131`) inserts a `claims` row before `heardThat`
and stamps `messages.claim_id` at the message-insert sites (`engine.ts:3492,3589`,
`server.ts:1432`). `perception.ts:259` already surfaces `claimId` to the client.
**New vs wiring:** ~10 lines; table, type, and read seam exist since ADR-0002.
**Unlocks:** attribution — "*Josef says* Václav has something going with Anna" — and the
future `lie` verb (`deceptive` finally has a possible writer). Defer `lie` itself (see §4).

### Step 5 — Beliefs must cost something (S/M)
**What:** The BELIEF → RELATIONSHIP → CONSEQUENCE edge for social facts.
(a) When `heardThat`/`sawThat` lands a belief of kind `unfaithful`/`courting` whose subject is
someone the holder is bonded to (spouse/betrothed/lover — `bondBetween`), apply the existing
`betrayed` stimulus (`relationships.ts:530`) scaled by belief confidence: Václav's trust in
Marie falls *because he heard*. (b) Wire `suspicionAgainst` (`crime.ts:155` — currently called
only inside its own file, despite its comment claiming hire/lend read it) plus `stole`/`skimmed`
beliefs into `hire` and `lend` scoring in `native.ts`.
**New vs wiring:** (a) ~20 lines in the belief-write path; (b) a few score terms. The vote
already reads trust/affection (`native.ts:1541`), so **Václav's fallen trust swings his vote,
and Tomáš's edge in the election is automatic** — no new "Tomáš uses it" code needed for the
acceptance test. (A native `accuse` generator so Tomáš can use it *publicly* is a good S-sized
follow-up, not on the critical path.)
**Unlocks:** stations 7, 8, 9 for information; the dead dims (rivalry, fear via betrayal)
start being written by life instead of only by seed.

### Step 6 — The future gets a row: invitations and commitments (M)
**What:** Exactly arch-04 §6, plus the native generator.
- `invite` verb in `grammar.ts` (~6 lines) — `Invited`'s `TOWARD_YOU` membership and 0.6
  perception weight are already waiting at `perception.ts:54,70`. `respond` gains an `accept`
  stance.
- **First writer and reader of the `goals` table**: add `due_tick`, `place_id` columns
  (dead table, free migration); a `social_commitment` row per party on acceptance
  (`urgency` = importance, `target_id` = the other, `status` active/kept/broken/lapsed).
- `commitmentsFallDue(world)` in the per-phase sweep beside `bornToday`/`keepOwed`
  (`tick.ts:255-273`, verified insertion point): both present → `CommitmentKept` +
  `promiseKept` delta, **local visibility, so Josef standing in the inn witnesses it** and — via
  step 1 — can gossip it; one waited → `CommitmentBroken` + the already-tuned `promiseBroken`
  delta (−0.30 trust); neither → lapsed, no cost. ~60 lines.
- The pull to be there: copy the harvest-feast move block (`native.ts:2153`), read open
  commitments from `goals` instead of the village-wide event. The reproach ("So you found time
  for me today?") is a `COMMITMENT` memory at break time, salience ~0.75 — `speech.ts:102`
  already surfaces top memories about the listener into the next conversation.
- **The native generator** — the piece arch-04 calls the hard one: an `invite` candidate in
  `candidates()`, gated like `court` (`native.ts:1891` pattern) on desire/affection toward the
  target plus INTIMACY/STATUS motivation (alive again thanks to step 2), proposing a place
  (the inn) and a time (next dusk). Set `justification.goalId` to the commitment row when acting
  on it — **the first non-null goalId in the project's history**, and the first time the causal
  graph can answer "toward what".
**New vs wiring:** the verb, the sweep, and the generator are new (~130 lines); the costs,
delivery arm (`messages.deliver_tick`), witness machinery, and reproach channel all exist.
**Unlocks:** principle 7 whole; DESIRE stops being ABSENT (a want now outlives a tick);
**the acceptance test now runs end to end**: Marie (ambitious, restless, desire toward the
player) proposes `invite` → commitment rows → both walk to the inn at dusk → `CommitmentKept`
witnessed by Josef → Josef's gossip candidate fires → `told` belief lands on Václav →
`betrayed` delta → trust falls → his vote and voice move → the election tilts. Ten stations,
no author.

### Step 7 — The surface tells the truth about all of it (M)
**What:** Playability, per principles 1, 2 and the identity ask — after the engine works.
- **Per-target affordances**: add `availableActionsToward(world, self, other)` and a per-person
  list beside `present[]`. Provably safe: `/api/act` never reads `available`; `observe()` has
  one caller; natives never call it (arch-05 §2). Gate person-verbs on
  `rel.interactions`, `socialKnowledge` filtered by subject = target or their kin ("Ask about
  her husband"), and dims thresholds for `accuse`/`threaten`. `nextRung()` is the working
  model — generalise it. Lead the person panel with the free-text `speak` field (`speak`
  already carries `text?`; no grammar change).
- **Consequence hints**: a `riskKey` beside `hintKey` (not `blockedReasonKey` — that disables
  the button; a warning must stay clickable, arch-05 §4). Rewrite the ~10 worst mechanical
  hints (`act.threaten` "Raises fear, destroys affection" → the human sentence). The good
  register already exists in the newest strings (`act.assault`, `act.flirt`).
- **The dossier learns who it is talking to**: `speech.ts:174` — add listener gender, age, and
  an address-form line derived from `getRelationship(them, me).dims.familiarity`/`affection`
  (stranger → "You're not from here, are you?"; friend → diminutive; enemy → surname). Two to
  ten lines in a function that already reads the relationship. Add the speaker's top motivation
  and active goal (rows exist after step 6) so the model stops inventing what she wants —
  arch-01's third biggest gap. Hedge `knows` entries below confidence ~0.7 as "you have heard
  that…" (arch-06 #3). Fix `openWho()` ignoring `blockedReason` (`index.html:2949`).
**New vs wiring:** mostly additive; the 234 `(a)` brackets and full i18n gender are **not** in
this step (see §4).

**Effort ladder:** S, S, S, S, S/M, M, M — seven working evenings to a passing acceptance test
plus one more for the surface, each evening shippable.

---

## 3. The one thing to build first

**Step 1: make native minds propose `gossip`** (with its two enabling fixes — the whitelist and
the `about`-array bug).

Why it wins: "Information must have its own life" is the owner's own center of gravity, and it
is the only station that is fully ABSENT while being ~95% built. The handler validates, writes
the `told` belief, emits `Gossiped`, and runs reactions — probe-proven end to end; `voiceRumour`
is wired to render it and falls back to deterministic templates with no model; the i18n exists
in three languages. The entire missing piece is one candidate generator and two one-line fixes.
Nothing else in the plan pays off without it: a secret in a world where information does not
travel is a private variable (arch-01's words); a commitment nobody can be seen breaking is a
calendar entry; a trust fall nobody caused by *telling* is a scripted event. And it is the
first time temperament (`curiosity`, `socialOpenness`) ever reaches a decision — two dead
columns come alive with the same 15 lines.

**The evening it lands:** the village starts talking. `told` beliefs appear in the database for
the first time; the feed shows "Dren says Sela works for Hale" rumour lines (template-rendered,
free); a quit that only one room witnessed now spreads outward mouth to mouth instead of leaving
23 people permanently wrong; and the player overhears things about people who are not in the
room — the first moment the world visibly knows things the player didn't watch happen. It is
also the cheapest possible integration test for steps 3–5, because every distortion and cost
mechanic finally has traffic to act on.

(Do step 2's ten-line drift fix the same evening — it is too small to be "the thing" but
everything motivational downstream starves without it.)

---

## 4. What NOT to build

- **The Qwen persistence verbs as they stand.** `breatheIntoSpeech` rewrites `messages.text`
  and `spinARumour` inserts `rumours` rows — model output becoming the durable historical
  record with only name/number guards. That is the model authoring facts (principle 8). Leave
  `QWEN_BASE_URL` unset until each has a fact-check against the speaker's actual beliefs and
  memories. The rumour system is steps 1+3+4, not `spinARumour`.
- **A `lie` verb, yet.** Deception is designed for (`claims.deceptive`), but it multiplies the
  audit surface of every belief write. Land truthful transmission first; add `lie` only once
  step 4's claims are stable, as a claim whose value contradicts the speaker's own belief.
- **LLM-generated affordances.** "Options born from the conversation" must be derived from
  engine state — `socialKnowledge` filtered by target, `kinOf`, dims, commitments — never from
  the model reading the transcript and proposing buttons. A model-invented option is a
  model-invented fact with a click target. Same rule for any "dramaturg" that nudges the world.
- **New relationship dimensions** (resentment, envy, loyalty, suspicion). Re-measurement shows
  five of the existing eight barely exist in behaviour; the drought is upstream (no acts fire
  that write them). Widening a vector nobody fills breaks nothing and fixes nothing. Revisit
  only if, after steps 5–6, play shows `rivalry` cannot tell "he stood me up" from "he is my
  rival".
- **Player-privileged features.** No player-only rumour journal, commitment planner, or
  insight panel; the player already enjoys verbs natives cannot reach (`promise`, `gossip`,
  `ask_about`, `teach`, `threaten` have no native generator), which is how `Promised` became a
  dead letter — a verb only the player can use produces a mechanic the world cannot mean. Every
  verb added in this plan ships with its native generator or does not ship. Likewise nothing
  may read `truth` on the player's behalf — he learns by standing somewhere, like everyone.
- **A planning engine.** Goals-as-rows plus one candidate term that reads them is enough for
  the slice. GOAP/hierarchical planners are the six-week trench, and the argmax with persistent
  objects is the same architecture the rest of the engine already speaks.
- **The full i18n gender rewrite, now.** 234 `(a)` brackets across 9 files, and ~200
  `world.emit` sites store display names, not ids — the retrofit is a trench. Do the dossier
  listener-gender fix (two lines, kills the worst symptom); schedule the `t()` gender channel
  as its own later project.
- **Anything that closes the retreat leak by hiding it at the screen.** The fix is at the
  belief boundary: `publish` and `witnessPlace` skip `isUnwitnessed` places — do it as part of
  step 1, since the moment gossip works, a fact witnessed in a sealed room becomes a claim that
  travels, which is exactly what the retreat was built to prevent.
- **And a process note that is really a build item:** the project has no typecheck. Three of
  the bugs in this chain (`SECURITY`/`BELONGING` motivations dropped on the floor, `publish`
  handed an event id, the `about` array) were type errors Node silently stripped.
  `npm i -D typescript && tsc --noEmit` in CI is an S that pays for itself weekly.

---

## 5. The honest cost line

**Deterministic, offline, zero marginal cost — the whole causal skeleton.** Steps 1–6 in
their entirety: gossip proposal, whitelist, drift fix, distortion, claims, belief costs,
hire/lend/vote wiring, invite/commitment/sweep, goal rows, plus the typecheck. The acceptance
test runs headless with no key configured: rumour and event text render from the deterministic
templates (`voice-strings.ts`), the `Gossiped`/`CommitmentKept`/`CommitmentBroken` events, the
trust fall and the election swing are all engine arithmetic. This is where the *story* lives.

**LLM — money and latency — is skin, and it is already flowing.** `ANTHROPIC_API_KEY` is set;
`speakBack` fires on every player `speak`/`ask_about` (urgency `now`, player waiting — the
latency-sensitive path) and its reply is persisted to `messages` today. `voiceAct/Felt/Bargain/
Rumour/Place` are cached per event and fall back to templates. `QWEN_BASE_URL` is unset, so the
ambient Qwen verbs cost nothing — keep it that way (§4). The slice adds **zero new LLM call
sites**; step 7 changes only prompt *content* (listener identity, motivation, goal, hedged
claims) at no added spend. Net effect of the slice on cost: none up front, and each dossier
improvement makes the paid calls say truer things. When a local Qwen endpoint exists later, it
takes the cached ambient lanes and Claude keeps only the player-facing turn — that is the cost
lever, and it is orthogonal to everything above.

**One paid-path caveat:** because `speakBack` output persists, step 7's dossier hedging is the
only slice item with a correctness (not just quality) stake in the LLM path — a model told
rumours as facts writes confident slander into the permanent conversation record in the
character's own voice.

---

*Sources: arch-01..06 in this directory; re-verified against the tree 2026-09-01 (grep results
and `data/long.sqlite` measurement in this synthesis are mine, not quoted).*
