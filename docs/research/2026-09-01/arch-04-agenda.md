# arch-04 — Agenda, initiative and the commitment to the future

Read-only audit. Nothing in `C:\Users\Jan\PhpstormProjects\Living Village` was modified.

**Evidence base**

| run | command | db |
|---|---|---|
| A | `node --no-warnings src/run.ts --fresh --days 60 --seed 777` | `scratchpad/arch-agenda.sqlite` (tick 240, 34 people, 5714 events) |
| B | player-probe, 30 days, player starves | `scratchpad/probe-agenda.sqlite` |
| C | player-probe, 30 days, player kept fed | `scratchpad/probe2.sqlite` / `probe3.sqlite` (tick 128, 35 people, 4258 events) |

Probe script: `scratchpad/agenda-probe.mts`. It seeds the same village, writes the
exact `characters` row the join handler writes (`src/adapter/server.ts:876-903`,
`mind='human'`), emits `Arrived`, calls `beginLife`, and then runs 30 days
**submitting not one intent**. Everything the player receives is therefore
unprompted by construction. Runs B and C differ only in whether `food_days` is
topped up (an idle player starves by day ten and truncates the window).

---

## 1. Does an NPC ever approach the player unprompted?

**Yes — 35 times in 30 days, and every single one of them is `speak`.**

Run C, player standing on the square then in the café (the busiest room,
22 of 35 people), 120 ticks, zero player intents:

```
-- acts TOWARD the player (target_id = player)
   Newcomer  by Oda Belan   x1   (tick 8, the scripted arrival)
   Spoke     x35            by 29 distinct villagers, ticks 9..116
   TOTAL toward player: 36
```

Nothing else. No gift, no comfort, no courtship, no invitation, no question, no
threat, no offer of work, no gossip, no promise. Not one act with content.

The contrast is the number that matters. A **native** standing in the same room
over the same window received **80 acts across 8 kinds** (`Spoke x28, Sold x23,
Bought x11, Reacted x8, Voted x7, Stolen x1, RungRefused x1, Comforted x1`). In
run B the starving player did draw six `Gifted` and one `ReliefGiven` — the
charity clause and the parish. Feed him and even that stops.

### Why it comes out this way

`candidates()` (`src/agent/native.ts:372`) builds every targeted candidate from

```ts
const others = world.charactersAt(self.placeId).filter((c) => c.id !== self.id);
```
— `src/agent/native.ts:375`

There is **no filter on `mind`**. The wall is honoured: a player is an eligible
target exactly like anyone else, and `src/world/tick.ts:183` (`if (c.mind !==
'native') continue;`) makes sure nobody thinks *for* him. That part of the design
is correct and worth saying plainly.

What excludes him is that every targeted candidate above `speak` is gated on a
relationship that only prior interaction can build:

| candidate | line | gate |
|---|---|---|
| `speak` | 1711 | none — and it carries a `fam < 0.2 ? 0.2 : 0` *stranger bonus* |
| `comfort` | 1810 | target's `belonging > 0.5` or `hunger > 0.6` |
| `gift` (flowers) | 1823 | `aff > 0.15` |
| `gift` (food) | 1858 | target's reserve `< 2` **and** giver holds ≥ 8 |
| `court` | 1891 | `fam >= 0.3` and mutual orientation |
| `proposition` | 1797 | inside a `brothel`, `coin >= 6` |
| `threaten` | 1902 | `rivalry > 0.35` or `affection < -0.4` |
| the ladder | 1770 | the rung below actually reached |

A player who has done nothing has `familiarity ≈ 0` and no history, so exactly one
candidate is ever live for him — and it is the emptiest verb in the grammar. He is
not shut out; he is **starved of the inputs every other verb reads**. The world
will only ever greet a stranger.

Worse, the greeting is literally empty. Of 37 messages delivered to the player,
**one** had text (the onboarding guide's line); the other 36 were `''`, because
`speak` is submitted with `text: ''` (`native.ts:1713`) and the voice layer was
not producing a line in this configuration.

### The one exception, and what it costs

The single place in the codebase where somebody genuinely walks up to a newcomer
is `beginLife` (`src/world/onboarding.ts:139-232`). It is well written and it is
real state — the guide is chosen by fit (`chooseGuide`, :58), she is physically
moved (`world.moveCharacter`, :148), a public `Newcomer` event is emitted, both
sides get a memory, and if the newcomer is poor a loaf leaves her bag and becomes
a `DEBT` memory.

But it **bypasses the action grammar entirely**. No `move` intent, no `give`
intent, no validation, no `intents` row. It is the one scripted approach in the
world, it fires once per lifetime, and it is exactly the shape the whole game
needs generalised. `ev.onboard.met` fired once in run C; `Newcomer` events: 1.

### Reactive initiative, and its ceiling

`reactiveIntent` (`src/agent/native.ts:2670-2734`) is the only path where a native
acts *because of* the player. It is a good piece of code — it appeals to an
authority in the room, or flees, or answers in kind, all through the same grammar.
But line 2682:

```ts
const hostile = act === 'threaten' || act === 'accuse' || act === 'steal';
if (!hostile) return null;
```

Three verbs. Be kind to somebody and nothing they do about it is a deed. In run A
`Threatened` = 0 and `Bribed` = 0, so this path never fired at all.

**Answer: 35 acts in 30 days, of one kind, `speak`, all of them empty. There is no
mechanism by which an NPC forms an intention *about the player* and acts on it.
The only NPC who ever comes to you with a reason is the onboarding guide, once,
outside the grammar.**

---

## 2. How a goal becomes a plan

It does not. **There is no plan.** Each tick is an independent argmax over
affordances.

`decide()` (`src/agent/native.ts:2487`) in full:

```ts
const ranked = candidates(world, self).sort((a, b) => b.score - a.score);
if (ranked.length === 0) return null;
const chosen = ranked[0];
if (chosen.score <= 0) return null;
...
const justification: Justification = {
  goalId: null,            // <- always
  ...
  memoryIds: memories.map((m) => m.id),
  decidedBy: 'utility',
};
```

Measured, run A: **4118 of 4118 intents carry `goalId: null`; `decidedBy` is
`utility` for 100% of them.** There is no other value it could take from this
path.

Two structural consequences:

1. **`recallAbout` is called at line 2495, AFTER `ranked[0]` was chosen.** Memory
   is stapled to the record of a decision it did not influence. It is the only
   memory read in the whole cognition path. So the arc *MEMORY → new DESIRE* is
   open: **no memory of any kind ever moves a score.** Feeling does
   (`getRelationship(...).dims`), belief does (`plannedStock`), memory does not.
2. The `goals` table exists (`src/core/db.ts:304-315`) with exactly the right
   columns — `character_id, motivation, kind, target_id, urgency, secrecy,
   status, created_tick` — and has **zero writers and zero readers**. Confirmed
   by grep; `docs/audit-unwired.md:592` and `docs/BACKLOG.md:193` already list it.
   `src/world/goals.ts` is *not* that table: its header says so outright — "A GOAL
   IS A READING, NEVER A ROW… Delete this file and the world loses nothing" — it
   derives 2–3 ambitions for the player's HUD from pantry/bonds/purse and is
   never consulted by cognition.

### The election, traced end to end

This is the owner's own example, so I ran it.

Run C, `el_bailiff_12`, opened tick 12, closed tick 40, **27 candidacies** out of
34 adults. What did a candidate mechanically do about wanting to win?

```
Mara Teln   during the week: Moved x8, Sold x7, Worked x4, Ate x3, Spoke x1, OfficeClaimed x1
Sera Vane   during the week: Moved x17, Spoke x4, Ate x4, OfficeClaimed x1
Ivo Sarn    during the week: Moved x12, Spoke x7, Comforted x4, Ate x4, Voted x1, OfficeClaimed x1
Orin Vask   during the week: WagesPaid x19, Moved x6, Worked x5, Ate x5, Sold x3, Spoke x2, OfficeClaimed x1
... (27 rows, all the same shape)
```

Every one of them: `OfficeClaimed x1`, then back to walking, eating and working.
**Not one campaigning act by any candidate in a four-week window.** Ivo Sarn won.

The chain is:

```
motivation POWER+STATUS > 0.25          native.ts:1554
  -> candidate `claim_office`           native.ts:1556
     score = wants*1.4 + standing*0.5 - riskAversion*0.3
  -> engine handler                     engine.ts:4609
     sets truth `wants_office` = 1, emits OfficeClaimed
  -> [nothing]
  -> settle() counts ballots            elections.ts:settle
```

And the votes he needs are scored, in *other* people's heads, from state he has no
verb to touch (`native.ts:1541`):

```ts
score: 0.12 + rel.dims.trust * 1.2 + rel.dims.affection * 0.8
     + (rel.dims.fear ?? 0) * 0.4 + cand.standing * 0.3
```

Trust, affection, fear, standing. All four are earned by unrelated life, and
nothing in the candidate's own candidate-set is aimed at moving them. There is no
"ask X to support me", no persuasion, no canvassing, no promise-to-a-voter, no
target list. `Supported` events: 0. The desire is real and it is *inert* — it
produces one act and then evaporates.

### The whole verb surface a native mind can actually reach

Grepped from `native.ts`, then confirmed against `intents` in both runs:

**Ever chosen (run A, 60 days):** `move 1905, speak 782, eat 741, work 406,
gift 196, sell 112, buy 97, comfort 61, steal 40, set_price 34, claim_office 31,
gather 25, support 24, pay_wages 22, lend 19, court 19, seek_work 16, hire 16,
rest 14, flirt 13, quit 12, tend 6, repay 6, public_works 3, forgive_debt 3,
distribute_relief 3, slaughter 2, levy_tax 1` — 28 verbs.

**In the grammar and never once chosen in 60 days:** `promise`, `ask_about`,
`gossip`, `threaten`, `bribe`, `teach`, `accuse`, `respond`, `proposition`,
`give`, `assault`, `kiss`, `lie_with`, `provide`, `settle_keep`, `requisition`,
`store`, `withdraw`, `dispose_estate`, `found`, `donate`, `improve`, `dismiss`,
`demand_repayment`, `seize_collateral`, `hasten`, `wait`.

`promise`, `ask_about`, `gossip`, `threaten` and `teach` **have no candidate
generator in `native.ts` at all** — grep for `type: '<verb>'` returns nothing.
They are player-only verbs.

**Answer: goal → plan does not exist. A goal is a scalar on `Character.motivation`
that multiplies one affordance's score for one tick. There is no intent, no
sub-goal, no target list, no persistence, no multi-step anything. `goalId` is
`null` on 4118 of 4118 decisions, by construction.**

---

## 3. What a `Promised` actually is today

**It is a log line and a memory row that nothing reads. It has no subject, no due
time, no check, and no consequence.**

### What the verb accepts

```ts
{ type: 'promise', duration: 0, params: [C('to'), T('what')],
  visibility: 'local', weight: 0.35, requiresCoPresence: true, ... }
```
— `src/world/grammar.ts:161`

`what` is a `text` param. Free prose, capped at 160 characters. **No place, no
time, no kind, no expectation.**

### What the handler does

`src/world/engine.ts:4587-4607`, in full:

1. Resolve `to`; refuse if unknown.
2. `what = String(intent.params.what).slice(0, 160)`.
3. `world.emit({ type: 'Promised', ..., payload: { what } })`.
4. One `INSERT INTO memories`, kind `'PROMISE'`, into **the target's** memory
   (`to.id`), salience 0.6, emotion 0.2.
5. Return ok.

That is the entire lifecycle. No table, no due tick, no status, no truth
proposition, no relationship delta at the moment of promising.

### What ever reads it

Nothing that matters.

- `'PROMISE'` as a memory kind: one write (`engine.ts:4599`), one type
  declaration (`src/core/types.ts:408`). **Zero reads that filter on it.**
- The row *is* returned by `recallAbout` (`native.ts:2433`), which selects by
  subject and ignores kind — but `recallAbout` is only called at `native.ts:2495`
  **after** the winning candidate was chosen, and at `:2688` to decorate a
  reactive justification. It becomes `justification.memoryIds`. It also reaches
  `src/agent/speech.ts:102` as flavour context for a line.
- So a promise can be *mentioned*. It can never *cost* anything.

### Kept and broken

`promiseKept` / `promiseBroken` are real stimuli with real deltas:

```ts
case 'promiseKept':   return { trust:  0.14, respect:  0.06, affection:  0.04 };
case 'promiseBroken': return { trust: -0.30, affection: -0.10, respect: -0.08 };
```
— `src/world/relationships.ts:439-443`

They have exactly three callers, and **none of them is the `promise` verb**:

| caller | what it actually means |
|---|---|
| `engine.ts:3317, 3331` | an employee **quits** owing work |
| `engine.ts:3385` | **wages** paid or missed on payday |
| `engine.ts:4414` | a **debt** repaid |

Employment and debt. Both are contracts with tables and due dates. The social
promise borrows their vocabulary and none of their machinery.

`ev.promiseBroken` (`src/i18n/index.ts:172`) and `mem.brokePromise` (`:435`)
are localised in both languages and **emitted by nobody**.

### Live data

Run A, 60 days, 34 people, 5714 events — and run C, 30 days:

```
Promised events:      0        PROMISE memory rows:  0
PromiseKept events:   0        PromiseBroken events: 0
```

**Zero.** No native mind can promise: there is no `type: 'promise'` candidate in
`native.ts`. It is offered to players only, at `src/world/perception.ts:507`
(`add('promise')` whenever anyone else is in the room). The owner's play log line
`John Sievert slíbil(a) Maya Fenn: sex.` was a *human* pressing the button — and
the string `ev.promised` is the whole of what came of it.

**Answer: today a promise is (a) one append-only `Promised` event whose payload is
a 160-character string, and (b) one memory row in the promisee's head that is
never queried by kind and never scored. It has no due time. Nothing checks it.
Keeping it costs nothing and breaking it costs nothing — the two stimuli that
*would* cost something are wired only to wages and debt.**

---

## 4. `Invited` and expectation

**`Invited` is a dead constant. It appears on exactly two lines, both of which are
lookup tables, and there is no verb, no handler, no emitter and no reader.**

```
src/world/perception.ts:54   'Courted','Comforted','Helped','Taught','Invited','Promised',   <- TOWARD_YOU set
src/world/perception.ts:70   Promised: 0.65, Invited: 0.6, Taught: 0.6, ...                  <- WEIGHT map
```

That is the complete grep across `src/`, `test/`, `scripts/` and `docs/` for
`Invited`. There is no `invite` in `ACTIONS` (`grammar.ts`), no `invite` handler in
`engine.ts`, no `Invited` in `world.emit`. `Invited` events in both runs: **0**.
Somebody wrote the perception weights for a verb that was never built.

### Is there *any* "expect X somewhere at a time"?

Three near misses, all instructive, none of them per-person:

1. **The harvest feast** — `native.ts:392` reads a `HarvestFeast` event from the
   last 4 ticks and, for that day only, adds a strong `move`-to-square candidate
   (`:2153`, score 1.5) and loosens the crowd damper on `speak` (`:1721`, ×1.8)
   and on the ladder (`:1780`, ×1.5). The header calls it "an appointment". It is
   the right *shape* — a future event pulling behaviour — but it is a village-wide
   calendar flag. Nobody expects any particular person, and **nothing checks who
   came.**
2. **The evening brothel pull** — `native.ts:1508-1522`. A phase-of-day tie: at
   `dusk`/`night` a house's people are pulled to it. Again a schedule, again with
   no expectation of an individual.
3. **`messages.deliver_tick`** (`src/core/db.ts:440`) — a per-message future
   delivery time, picked up by `perception.ts:250` (`WHERE delivered = 0 AND
   deliver_tick <= ?`) and marked at `:322`. The mechanism is **live and correct**.
   Every one of the six call sites sets `deliver_tick = world.tick` (immediate),
   so it has never carried anything into the future — but it is the delivery arm a
   scheduled reproach would need, already built.

### And there is the retreat problem

`bonds` has `since`/`until`. `contracts` has `due_tick`. `pregnancies` has
`due_tick`, swept at `birth.ts:175`. `elections` has `closes_tick`, swept at
`elections.ts:electionDawn`. `office_terms` has `term_ends`.

The world knows perfectly well how to hold a date and check it at dawn. It does it
for money, for babies, for offices — **for everything except a person's word.**

---

## 5. `leverageOver` and pressure/patronage

The prior audit is **correct, and I can put a number on it.**

### `leverageOver` is live code with no caller

`src/world/granary.ts:687`. Its own header says what it is for: "so that
perception can show it, cognition can weigh it, and a labourer standing in front
of a man with four hundred sacks knows what he is standing in front of."

Every importer of `granary.ts` in `src/`:

```
src/adapter/admin.ts:37       ensureGranaryTables
src/seed/village.ts:10        ensureGranaryTables
src/world/engine.ts:106       (store/withdraw handlers)
src/world/perception.ts:33    holdingsOf
src/world/survival.ts:33      intoCommonStore
src/world/tick.ts:48          distributeParishRelief, looseSpoilage, outOfCommonStore, spoilStored
```

`leverageOver` is in none of them. Its only consumer in the repository is
`test/seasons.test.ts:798-843`.

**And it would return a real number.** Computed live against run A at tick 240:

```
Hale Dorn holds 226.1 day-meals of the village's 406.3
Bralt Ose holds 1.3
leverageOver(Hale, Bralt) = 0.43
```

0.43 out of a theoretical 1.0, in February, in a village where one man holds 56%
of the food. Perception does not show it. Cognition does not weigh it. Neither
man knows.

### The rest of `docs/pressure-and-patronage.md`

Verified line by line against the tree. The doc's own status table is honest; here
is what I could add:

| design item | doc says | verified |
|---|---|---|
| Wages in kind from the whole barn | built | ✔ `hire` gate + `pay_wages` |
| Standing counts dependents | "built, and it does not fire" | ✔ still true, and see below |
| Five kinds distinguished (charity/gift/wage/maintenance/patronage) | not built | ✔ one verb, `gift`, for all five |
| Dependence graph | not built | ✔ nearest thing is `employment`; **1 active row in 60 days** |
| Patron's obligations, and failing them | not built | ✔ nothing reads dependents on the failure side |
| Resentment / desire for independence | not built | ✔ no such dim; `obligation` exists but only rises |
| Meat: keeping, curing, carriage | not built | ✔ no purpose edges for it in `SEED_PURPOSES` |
| The tally (credit in kind) | not built | ✔ `contracts.principal` is coin only |
| Weather/hail/illness/plague | "not built" | **stale for illness** — `worldShocks` is live (`tick.ts:266`); run A: `TookIll 57, Recovered 41, DiedOfIllness 15, SkyBrooding 1, SkyCleared 1`. `Hail`: **0** |
| War, levy, `away`, news, return | "not built" | **partly stale** — `outsideWorld` is live (`tick.ts:267`, `warfare.ts`), but `Levy` and `Conscripted` events in 60 days: **0** |

The one patronage lever that *is* wired: `urgeToKeepPeople` (`caste.ts:276`) is
read at `native.ts:410` and feeds **exactly one score** — the `hire` candidate at
`native.ts:1247` (`patron * 1.6`). That is the whole of patronage in the engine.

### The blocker has changed, not gone

The doc blames motivation normalisation (`Hale: STATUS 0.039 POWER 0.039`).
`driftMotivation` (`native.ts:2578`) was written to fix exactly that, and it
works — but measured at tick 240 of run A:

```
Dren Coll   STATUS=0.365  POWER=0.187  SURV=0.001  coin=81  standing=1.00
Lira Tost   STATUS=0.004  POWER=0.004  SURV=0.972
Sela Ward   STATUS=0.004  POWER=0.004  SURV=0.971
Bralt Ose   STATUS=0.004  POWER=0.004  SURV=0.972
Hale Dorn   STATUS=0.004  POWER=0.004  SURV=0.966   <- holds 226 of 406 day-meals
```

The drift's starvation clause (`reserve <= 0` → drain 12%/day into SURVIVAL,
`native.ts:2597`) has flattened 33 of 34 people to `SURVIVAL ≈ 0.97`. **The richest
man in the village has STATUS 0.004** — because `starvationOf` reads his *reserve*,
and his 226 day-meals are grain and flour he never mills, so his reserve reads
empty and the drift treats him as starving.

So the doc's conclusion still stands with a different cause: nothing driven by
`motivation` fires, for anybody but the one man who happens to be fed.

### What it would take to make it live

Smallest honest sequence:

1. **Fix the drift's reserve reading first.** Until `starvationOf` counts a man's
   convertible stores, 33 of 34 minds are locked in survival and every
   ambition-driven system below is dead on arrival. One-line-ish, and it unblocks
   everything else in this section.
2. **Call `leverageOver` from two places.** Perception: a line in the room
   narration when leverage over the viewer exceeds ~0.25 ("Hale's barn is the only
   full one left"). Cognition: as a multiplier on `hire`, `lend`, `proposition`
   and `demand_repayment` scores, and as a *divisor* on the weaker party's
   `threaten` and `quit`. This is pure wiring; the function is finished and tested.
3. **A `dependence` view over `employment` + `contracts` + long-run `gift`
   recipients**, with `since`. That is the dependence graph, and it needs a table
   only if you want maintenance and patronage distinguished by repetition —
   which is the doc's whole point, so it does need one.
4. Only then: obligations, resentment, failing a client.

---

## 6. What `social_commitment` would need

The owner's record:

```
social_commitment: person Marie, player Jan, place Inn, time evening,
                   expectation player_arrives, importance 0.72
```

Mapped onto tables that exist.

### The four pieces

**(1) What creates one — one new verb, and one param on an old one.**

Add to `ACTIONS` in `src/world/grammar.ts`:

```ts
{ type: 'invite', duration: 0,
  params: [C('to'), P('place'), T('when')],
  visibility: 'local', weight: 0.4, requiresCoPresence: true,
  hintKey: 'act.invite', group: 'social' }
```

`Invited` already has its `TOWARD_YOU` membership and its 0.6 perception weight
waiting for it at `perception.ts:54,70`. Add `when` and `place` as optional params
to `promise` so "maybe I'll come" and "I'll bring the grain Thursday" are the same
row shape.

The reply is the important half and it already exists: `respond`
(`grammar.ts`, params `to`, `stance`, `text`) is the verb whose stated purpose is
"the one verb in the grammar whose main effect is on the SPEAKER's own feelings".
A `stance` of `accept` / `demur` / `refuse` against an open invitation is what
turns "maybe I'll come" into a record. **This is the smallest possible surface: one
new verb, two optional params, one new stance.**

**(2) What stores the due time — the `goals` table, plus two columns.**

`src/core/db.ts:304-315` already has:

```sql
CREATE TABLE goals (
  id, character_id, motivation, kind, target_id,
  urgency, secrecy, status, created_tick
);
```

`urgency` is the owner's `importance`. `target_id` is the other person. `kind` is
`social_commitment`. `status` is `active` / `kept` / `broken` / `released`.
`character_id` is whose commitment it is. Missing: **`due_tick INTEGER`** and
**`place_id TEXT`**, and an index on `(status, due_tick)`.

Zero writers, zero readers today — so this is a free table, not a migration risk.
Two commitments per invitation (hers to be there, his to come), each a row,
each visible to its owner only when `secrecy` allows.

Prior art for the shape is everywhere: `contracts.due_tick` (`db.ts:343`),
`pregnancies.due_tick` (`birth.ts:70`), `elections.closes_tick`,
`office_terms.term_ends`.

**(3) What checks it — one function in the dawn sweep.**

`src/world/tick.ts:255-273` already runs `bornToday(world)`, `keepOwed(world)`,
`parishFeedsTheHungry(world)`, `combatUpkeep(world)`. Add `commitmentsFallDue(world)`
beside them, running every phase (not only dawn — "evening" is a phase):

```
for each goals row: kind='social_commitment' AND status='active' AND due_tick <= tick
    both parties at place_id ?
      -> emit CommitmentKept, react(other, me, {kind:'promiseKept'})
      -> and: everyone else in the room witnesses it. That is already free —
         `world.emit` with visibility 'local' plus the existing perception
         pass is exactly how "Josef saw Jan and Marie together" becomes a
         thing Josef could gossip about.
    only the expectant party there ?
      -> emit CommitmentBroken, react(waiter, absentee, {kind:'promiseBroken'})
      -> status='broken', keep the row (ADR-0005: history is never deleted)
    neither ?
      -> status='lapsed', no delta. Nobody waited, nobody was stood up.
```

`react()` and the two stimuli are **already built and already tuned**
(`relationships.ts:439-443`: kept `+0.14 trust`, broken `-0.30 trust / -0.10
affection / -0.08 respect`). They are wired to wages and debt today
(`engine.ts:3317, 3385, 4414`) and this is the third caller they were named for.

**(4) What it costs to break, and the reproach.**

The feeling cost is the `promiseBroken` delta above — no new arithmetic. Two things
are genuinely new:

*Resentment.* The owner asks for resentment to rise. Check whether `rivalry`
carries it or whether a `resentment` dim is warranted — `RelDim` is a closed set in
`src/core/types.ts` and adding one touches `applyFeeling`, `decayFeelings`, the
digest and the impression thresholds. Cheapest honest answer: reuse `rivalry` and
let `affection`/`trust` carry the rest, and only add a dim if play shows the
existing four cannot tell "he stood me up" from "he is my rival".

*"So you found time for me today?"* Two halves, both cheap:
- **The line.** `messages` with `deliver_tick` set to the *next* time the two are
  co-present is the wrong shape (it needs a co-presence trigger, not a clock). The
  right shape is the one `speech.ts:102` already uses: it selects the speaker's top
  5 memories about the listener by salience. A `COMMITMENT` memory row written at
  break time, salience ~0.75, surfaces there automatically the next time she
  speaks to him. **That is wiring, not new machinery.**
- **The pull to be there.** She must actually go to the inn. That is a `move`
  candidate scored off an open commitment — precisely the feast block at
  `native.ts:2153`, generalised from a village flag to a per-person row. Copy the
  block, read from `goals` instead of the `HarvestFeast` event.

### New versus wiring

| piece | file | new? |
|---|---|---|
| `invite` verb + `promise` gains `place`/`when` | `src/world/grammar.ts` | **new**, ~6 lines |
| `invite` handler, `respond` stance `accept` | `src/world/engine.ts` | **new**, ~40 lines |
| `due_tick`, `place_id` on `goals` + index | `src/core/db.ts:304` | **new**, 2 columns on a dead table |
| `commitmentsFallDue()` | new `src/world/commitments.ts`, called from `tick.ts:~256` | **new**, ~60 lines |
| kept/broken feeling deltas | `relationships.ts:439-443` | **exists**, needs a third caller |
| witness → gossip → belief | `world.emit` + perception | **exists**, free |
| the reproach line | `speech.ts:102` + a `COMMITMENT` memory | **wiring** |
| she walks to the inn | copy `native.ts:2153` feast block | **wiring** |
| an NPC ever *offering* an invitation | `native.ts` `candidates()` | **new**, and this is the hard one |

That last row is the real work, and it is the same gap as §1 and §2: even with
`social_commitment` fully built, **no native mind would ever create one**, because
`candidates()` has no generator that reaches for a future. Until a goal can name a
target and survive a tick, the commitment table will fill up with nothing but the
player's own promises — which is exactly what `Promised` did.

---

## Summary

1. NPCs do approach the player: **35 acts in 30 days from 29 people — all 35 are `speak`, and 36 of 37 delivered messages were empty strings.** A native in the same room got 80 acts across 8 kinds.
2. No filter excludes the player (`native.ts:375` ignores `mind`); what excludes him is that every verb above `speak` gates on familiarity/affection he has no way to have yet. He is starved of inputs, not shut out.
3. The only NPC who ever comes to you *with a reason* is the onboarding guide, once, in `onboarding.ts:139-232` — and she bypasses the action grammar entirely.
4. `reactiveIntent` (`native.ts:2682`) returns null for everything except `threaten`/`accuse`/`steal`. Neither fired once in 60 days.
5. There is no plan. `decide()` is argmax over affordances: **4118 of 4118 intents carry `goalId: null`, `decidedBy: 'utility'`.** The `goals` table (`db.ts:304`) has zero writers and zero readers.
6. **No memory ever moves a score.** `recallAbout` is called at `native.ts:2495`, after the winner is chosen — memory decorates the record of a decision it did not make.
7. 27 people stood for bailiff in run C. **Not one campaigning act between them** — `OfficeClaimed x1`, then back to walking and eating. Votes are scored from trust/affection/fear the candidate has no verb to touch.
8. A promise today is one `Promised` event with a 160-char string payload and one memory row of kind `'PROMISE'` that nothing ever queries by kind (`engine.ts:4587-4607`). **No due time, no check, no cost.**
9. `promiseKept`/`promiseBroken` are real and tuned (`relationships.ts:439-443`) but wired only to wages and debt (`engine.ts:3317/3385/4414`). `Promised` events in 60 days: **0** — no native mind can promise; it is a player-only verb.
10. **`Invited` is a dead constant** on two lines of `perception.ts` (54, 70). No verb, no handler, no emitter, no reader, 0 events. Nothing anywhere expects a named person somewhere at a time.
11. `leverageOver` (`granary.ts:687`) is imported by **no file in `src/`** — only `test/seasons.test.ts`. It would return **0.43** for Hale over Bralt at tick 240, and neither man knows. The patronage design is one lever wide: `urgeToKeepPeople` → the `hire` score. Its blocker is live but has moved: 33 of 34 people sit at `SURVIVAL ≈ 0.97` because `driftMotivation` reads an unmilled hoard as an empty reserve.
12. A social commitment needs four things: **a verb** (`invite` + `place`/`when` on `promise`, ~6 lines of grammar), **a row** (`goals` + `due_tick` + `place_id` — a dead table, free to claim), **a sweep** (`commitmentsFallDue` beside `bornToday` in `tick.ts:256`, ~60 lines), and **a cost** (already built and tuned; it just needs its third caller). The reproach is wiring — `speech.ts:102` already surfaces top memories about the listener. The genuinely hard part is none of these: it is that no native mind would ever create one, because `candidates()` cannot reach for a future.
