# What the bond engine needs wired

**Actor:** Claude Code (`actor_type: claude`) · **Source:** claude · **Project:** Living Village / World
**Scope of the work:** `src/world/relationships.ts`, `src/i18n/bond-strings.ts`, `test/bonds.test.ts`.
Nothing else was touched. Everything below is a request for `engine.ts`, `grammar.ts`,
`i18n/index.ts`, `native.ts`, `tick.ts` and `server.ts`, which are yours.

---

## 0. We built this twice — read this first

While I was working, `engine.ts` grew its own ladder: a `willing()` gate, a
`hasHappened()` rung check, `thirdParties()`, and `flirt` / `kiss` / `lie_with`
handlers. It is good, and it is the same idea. **You have to pick one**, because
two ladders writing two vocabularies into one event log is worse than either.

### They are not the same shape

| | engine.ts (yours) | relationships.ts (this work) |
|---|---|---|
| rungs | `flirt → kiss → lie_with` (three) | `flirt → court → kiss → intimacy` (four, per the constitution) |
| the willingness check | thresholds, then `rng.chance(0.35 + margin)` | fully deterministic from state |
| a refusal | costs the asker `affection -0.03` | costs the asker, costs more each time, and **lowers the willingness it was trying to raise** |
| attraction | not computed; the preference gate plus four thresholds | derived from eight inputs, with a readout of which one is leading |
| a human or external mind | `willing()` answers for them like anybody else | `decided: false`, and the attempt returns `awaiting_consent` |
| consequences | inline in the `lie_with` handler | returned as nine typed `Consequence` kinds for the engine to act on |
| jealousy | `thirdParties()`: `bond \|\| desire > 0.4 \|\| affection > 0.55` | `whoWouldCare()`, split into bond-claim and earned-longing, weighted, with the hurt landing on one person and the rivalry on the other |

### The two differences I would argue for keeping

**A refusal decided by a die can be farmed.** `willing()` ends in
`rng.chance(0.35 + margin)`, so the same suitor in the same state can ask again
next phase and get a different answer. Asking often enough therefore works, and
that is the one thing §VII says a rung must never allow. `willingness()` is
deterministic on state and adds a `pressed` brake of 0.14 per prior refusal, so
persistence actively closes the door. `test/bonds.test.ts` proves both halves.

**`willing()` answers for everybody, including a human and an external mind.**
That crosses the last line of §VII. `willingness()` returns `decided: false` for
any character whose `mind` is not `native` and computes no number at all — see §4.

### If you keep yours, three things to take from here

1. `attraction()` — the constitution's open item, "attraction is not yet derived".
2. `willingness()` in place of the `rng.chance` tail, or at least the `pressed` brake.
3. The `awaiting_consent` path for non-native minds.

### Either way, this is already done

**`rungState()` reads both vocabularies.** `Flirted`, `Courted`, `Kissed`,
`Intimacy` and **`LayWith`** all register as rungs; `RungRefused`,
`CourtshipRefused`, **`FlirtRebuffed`**, **`KissRefused`** and **`Declined`** all
register as refusals. A world that has been running on your verbs can be read by
this file without losing its history, and there is a test pinning it.

**One live incompatibility.** Your ladder has no `court` rung and mine requires
one before `kiss` (the constitution lists four). A world driven only by your
verbs never records `court`, so `attemptRung(..., 'kiss')` refuses with
`bond.block.skipped`. Either drop `court` from `RUNG_RULES.kiss.after`, or route
the existing `court` verb through the ladder — it already emits `Courted`.

### And the thing that will bite regardless

**The ladder has no memory except the event log.** `rungState()` reads `events`
for the pair, in both directions. If a handler does not emit, the rung did not
happen. `attemptRung` emits through the `emit` callback you pass it, so hand it
`world.emit` and it cannot desync.

**The old `court` handler emits a bare `Courted` every time it succeeds.** In a
45-day run that produced 196 of them for one pair, vaulted them over `flirt`,
and re-stamped `court` every phase so the `minPhasesSince` gate for `kiss` never
opened. Route `court` through `attemptRung` and it goes away.

---

## 1. `grammar.ts` — already done, with one gap

`flirt`, `kiss` and `lie_with` are in the grammar as of your edit. The only
thing missing against the constitution's ladder is that `court` is not treated
as a rung — it is still the old standalone verb. If you adopt the four-rung
shape, nothing new needs adding to `grammar.ts` at all: `court` is already
there, it just needs the handler in §2.

## 2. One handler shape, every rung

`flirt`, `court`, `kiss` and `intimacy` are the same handler with a different
constant. Everything else is inside `attemptRung`.

```ts
import {
  attemptRung, nextRung, mayWorldInitiate,
  type Rung, type Consequence,
} from './relationships.ts';

const rungHandler = (rung: Exclude<Rung, 'none'>): Handler =>
  ({ world, actor, intent, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };

    const r = attemptRung(world.db, actor, to, rung, world.tick, {
      // The ladder never writes an event itself. This is the only channel.
      emit: (ev) => world.emit(ev, causes),
      // Everyone standing there. This decides jealousy, gossip and reputation.
      witnesses: world.charactersAt(actor.placeId).map((c) => c.id),
      placeId: actor.placeId,
      rng: world.rng,
      // See §4. Absent for a native; supplied for a human or external mind.
      consent: consentFor(world, actor, to, rung),
    });

    if (r.outcome === 'blocked')  return { ok: false, code: 'refused', reason: r.reasonKey };
    if (r.outcome === 'awaiting_consent') {
      askForConsent(world, actor, to, rung, r.awaitingFrom!);   // §4
      return ok(r.eventId ?? '', 'ev.rung.asked', { actor: actor.name, target: to.name });
    }
    applyConsequences(world, r.consequences, r.eventId);         // §3
    return ok(r.eventId!, `ev.rung.${rung}`, { actor: actor.name, target: to.name });
  };

HANDLERS.flirt    = rungHandler('flirt');
HANDLERS.court    = rungHandler('court');   // replaces the existing court handler
HANDLERS.kiss     = rungHandler('kiss');
HANDLERS.intimacy = rungHandler('intimacy');
```

`attemptRung` already applies every feeling change, emits the rung or refusal
event, and returns the rest as consequences. It never depicts anything.

### What replacing `court` changes

The old handler had its own `receptive` test (`affection > 0.25 && desire > 0.2`
one-sided) and its own kin and preference checks. All of that is inside
`attemptRung` now, on both sides rather than one, and the refusal is priced.
Delete the old body; keep the verb.

## 3. `applyConsequences` — the part that belongs to you

`relationships.ts` applies all the feelings. These nine kinds are the things
that reach out into other systems, and they need you:

| kind | what the engine should do |
|---|---|
| `bond` | `createBond(...)` with `advance`/`strength`/`publicKnowledge`, emit `Bond:<kind>` with `causes` as `motivated_by` parents — the same code `maybeAdvanceBond` already has |
| `bondStrengthened` | already written to the `bonds` row; emit `ev.bondStrengthened` if you want it visible |
| `regret` | a `TRAUMA`/`AFFECTION` memory for `who` about `about`, salience from `weight`, emotion negative; emit `ev.regret` at `visibility: 'private'` |
| `secret` | a `SECRET` memory for every id in `holders`; this is the hook for the existing `unfaithful` proposition |
| `conception` | your call entirely. Suggest: emit `Conceived` with `actorId: motherId`, and a daily pass that emits `ev.childBorn` + `createBond('parent', ...)` at `dueTick`. **`maybeConceive` looks for a prior `Conceived` event to avoid a second pregnancy, so that event type is load-bearing.** `GESTATION_PHASES` is 360 (90 days) — short for a human and long for a 60-day run; move it if you disagree |
| `jealousy` | feelings already applied. Emit `ev.jealousy`; a `RELATIONSHIP` memory for `who` naming `hurtBy` and `rival` |
| `infidelity` | `publish(world, 'unfaithful', unfaithful, ...)` when `known` is true. When `known` is false, **write nothing anybody can read** — the world knows, the spouse does not, and that gap is the whole point of §IV of the constitution |
| `gossip` | feed `teller` a belief in the `unfaithful` proposition with confidence `strength`, so it travels down the existing rumour path |
| `reputation` | `world.addStanding(who, delta)` |

## 4. Consent, for a mind that brought its own

`willingness()` returns `decided: false` for any character whose `mind` is not
`native`, and `attemptRung` then returns `outcome: 'awaiting_consent'` with
`awaitingFrom` set. **It computes no number for them at all** — not a hidden
one, not a default. The world does not model that mind and does not guess.

The `respond` verb is already exactly the right shape for the answer. The
smallest wiring that works:

- on `awaiting_consent`, write a `messages` row to `awaitingFrom` (or surface it
  in `doneToYou`) with `ui.bond.asked`;
- when they answer, call `attemptRung` again with
  `consent: { [theirId]: true | false }`;
- a `respond` with `stance: 'accept'` from the person who was asked is a
  perfectly good `true`, and `refuse` a perfectly good `false`.

A pending offer should expire — a phase or two feels right — so an unanswered
proposition does not sit open forever.

**Do not** default an unanswered offer to yes, and do not let `stewardMode`
answer it. Standing orders may sell grain; they may not do this.

## 5. `native.ts` — two changes, and the second one is a live defect

**(a) Scoring the new verbs.** Use `nextRung` to know what is even on offer,
and the character's own feelings for whether to reach for it:

```ts
const offer = nextRung(world.db, self, o, world.tick);
if (offer.offered && offer.worldMayAct) {
  const drawn = Math.min(
    attraction(world.db, self, o).value,
    attraction(world.db, o, self).value,
  );
  out.push({
    type: offer.offered,
    params: { to: o.id },
    score: rel.dims.desire * 1.4 + aff * 0.8 + intimacy * drawn * 0.9
         - self.riskAversion * 0.4 - 0.2,
    driver: 'motivation:INTIMACY',
    targetId: o.id,
  });
}
```

**(b) `intimacy * drawn`, not `intimacy`.** The existing `court` scorer adds
the intimacy need flat (`native.ts:660`), and `driftNeeds` raises that need
0.02 a phase and nothing ever discharges it. It therefore reaches 1.0 for
everybody and then supplies +0.9 of score toward *every person in the room*.
In a 60-day run this had a 61-year-old priest proposition twelve separate
people and be refused by all of them: **285 `RungRefused` events against one
success.** Multiplying by mutual attraction took the same run to 15 rung events,
of which 9 were mutual.

This is section VII of the constitution as arithmetic: a general want is a
reason to go looking, never a reason for *this person*.

**(c) The need should discharge.** `tick.ts` raises `needs.intimacy` forever.
An advanced rung ought to lower it — `kiss` by perhaps 0.3, `intimacy` by 0.6 —
or the pressure never resolves and the ladder is the only thing absorbing it.

## 6. `i18n/index.ts`

```ts
import { BOND_EN, BOND_CS } from './bond-strings.ts';
const en: Dict = { ...BOND_EN, /* existing */ };
const cs: Dict = { ...BOND_CS, /* existing */ };
```

Put the spread first so anything you already have wins. `test/bonds.test.ts`
proves both locales cover every key, and that no line in either of them
describes the act.

## 7. `perception.ts` and `server.ts` — one optional argument

`impressionKey` takes a third parameter now, defaulted, so every existing call
still compiles:

```ts
impressionKey(rel, bondKind, rungState(db, viewerId, otherId).reached)
```

That is what makes "someone you have kissed" reachable as an impression
(`imp.flirtation` / `imp.courting` / `imp.kissed` / `imp.intimate`). Without it
nothing breaks; those four phrases are simply never shown.

For the profile popup, `nextRung(...).offered` is the honest answer to "what can
I do with this person", and `ui.bond.rung.*` names where the two of you have got
to without exposing a number.

## 8. `tick.ts`

Nothing required — `decayFeelings` keeps its signature. It now loads the bond
table once per pass instead of not at all, which is one extra query per decay
tick and no change to the call.

---

## What changed inside relationships.ts that you may not expect

- **`applyFeeling` no longer discards `resentment`.** Three call sites write it
  (the `respond` handler is one), it is not in `REL_DIMS`, and every one of them
  was being silently dropped by the `for (const dim of REL_DIMS)` loop. It now
  folds into `rivalry` (and a little affection). `normalizeDelta` is exported if
  you want to see it happen.
- **`checkProgression` is stricter.** A romantic bond now requires two adults,
  mutual derived attraction ≥ 0.3, and that the pair has actually climbed far
  enough: `lover` and `betrothed` need `court`, **`spouse` needs `kiss`**
  (`BOND_REQUIRES_RUNG`). Until the `kiss` verb is wired **no new marriage can
  form.** That is deliberate — a marriage that outruns the ladder is the thing
  the constitution forbids — but it is a live behaviour change and you should
  know about it before a long run surprises you.
- **`decayFeelings` decays per dimension, per bond, and per rung.** Desire fades
  fastest (0.032 a day), familiarity slowest (0.004), and a mature strong bond
  decays at about a seventh of the bare rate. Two pairs with identical feelings,
  one married a season and one not, are 2.4× apart after twenty days of silence.
  It also loads a `rungAnchor`: a pair in the middle of a courtship holds their
  feelings up even before any bond is written. Without that, a 150-day run
  produced twenty flirtations and not one kiss — every flirt decayed to 0.01
  before the two people happened to be in the same room again.
  Both indexes are one query per decay pass, not one per relationship row.
- **`impressionKey` gained a third, defaulted argument** (§7).
- **`feelingDelta` for `greet`/`converse` now diminishes toward a floor rather
  than toward zero.** This is the one change in here with world-wide reach, and
  it was found by measurement, not taste. `novelty` was `1 / (1 + interactions *
  0.12)`, which asymptotes to nothing; against a daily affection decay of 0.016
  that fixes the equilibrium affection between two villagers who talk every day
  at about **0.05** — on a scale where 0.45 is "someone dear to you". Over ninety
  days not one pair in the village ever passed 0.06. No courtship could climb
  past a flirt, and it read as a threshold problem when it was arithmetic. It is
  now `0.2 + 0.8 / (1 + interactions * 0.12)`: a fifth of the opening rate, held
  forever. Being known does not stop an ordinary kindness from landing; it only
  stops it from being remarkable. **Expect friendships, hiring and loyalty to
  move faster across the whole world — check it against your own runs.**

## Numbers you may want to move

All in one place, all with a reason rather than a taste:

| what | where | value |
|---|---|---|
| adulthood | `ADULT_AGE` | 18 |
| rung thresholds | `RUNG_RULES` | willing 0.12 / 0.26 / 0.40 / 0.50 |
| what a rung does | `RUNG_EFFECT` | desire +0.07 … +0.20, scaled by attraction |
| decay per dimension | `DECAY_RATE` | desire 0.032 → familiarity 0.004 |
| how long a bond takes to harden | `BOND_MATURITY_PHASES` | 120 (30 days) |
| how much a climbed rung resists forgetting | `rungAnchor` | 0.30 / 0.45 / 0.60 / 0.70 |
| gestation | `GESTATION_PHASES` | 360 (90 days) |
| conception chance | `maybeConceive` | 0.16 × youth × health × fed |

The flirt threshold started at 0.18 and a 30-day run produced **zero** rungs and
285 refusals: nobody in this village ever accumulates enough feeling to clear
it, because the lowest rung is meant to be a remark you can take back tomorrow.
0.12 is the value at which a village actually starts a courtship.

## Still open, and honestly so

- **Paid company** (constitution §VII) is not built. The hooks it needs are
  here — `willingness` already refuses a particular person for a reason of their
  own, and `commitmentBrake` already models coming to feel something for a
  regular — but no price, no house, no share. That is its own piece of work.
- **Nothing breaks a bond.** `endBond` exists and nobody calls it. A marriage
  that has gone cold should be able to end, and jealousy currently has nowhere
  to go except feelings.
- **Jealousy cannot act.** A third person feels it and remembers it; there is no
  verb for confronting anybody. `threaten`, `accuse` and `gossip` are all
  plausible outlets that native scoring does not reach for.
- **Tests, at the moment I finished:** `bonds` 31/31, `onboarding` 13/13,
  `economy` 7/7. Economy was failing mid-session (`unexplained -30.0` over 30
  days, identically with my changes and with the original `relationships.ts`
  restored, so never from this work) and is green again after your edit.
