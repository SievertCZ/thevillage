# Architecture

The system is one Node process holding two SQLite files: the world, and the
accounts that outlive it. Inside the process the world is stratified into six
layers, and cut once across all of them by a single boundary — reality on one
side, experience on the other. Everything below describes code that exists.
Where something is only partly built it is said so.

## The six layers

**Substrate.** Space and time. Places (`places`) form a graph joined by routes
(`routes`). Each place belongs to a settlement, named by `places.region`, and
only a leg that crosses from one region into another costs anything: walking
about inside the village is free however many doorways lie between, and Meridan
Market is three phases out and three back (ADR-0013). `World.pathTo` returns
the whole route and its cost so a character can say where they are going and
walk there; `World.nextHopToward` gives the first step for cognition that only
needs a direction.

Time is a single integer tick, four phases (`dawn`, `noon`, `dusk`, `night`) to
a world day, and `World.time()` derives day and phase from the tick rather than
storing them. What tick the world is *on* is not counted by a timer but derived
from the real clock: `tick = floor((now - epoch) / phaseSeconds)`, with `epoch_ms`
and `phase_seconds` stored on the world row (`src/world/clock.ts`). The server
holds a one-second catch-up loop that advances the world until it reaches where
the wall clock says it should be, bounded to 64 phases at a time so a laptop
waking from a week's sleep does not simulate a week in one blocking loop.

Three things follow. A restart catches up instead of losing time. Pace is a
property of the world rather than of whichever process is running it. And the
world can run genuinely slowly — the four presets are `real` (a world day per
real day), `brisk` (four hours), `fast` (one hour) and `demo` (forty seconds,
for development and unplayable by design). Slow time is not a limitation to be
tuned away; it is what makes travel, work and waiting for somebody mean
anything.

**Economy.** Ten goods and a short production chain: `RECIPES` turns grain into
flour at the mill and flour plus wood into bread at the bakery; `GATHERABLE`
lets a character pick up flowers, wood or a book with no inputs and no owner.
Facility owners take a `toll` share of other people's labour, and `self_made`
records what an owner gathered or made themselves, so a gift of flowers you
picked carries more weight than one you bought. Prices live per place and per
good with a `reference` and a mean-reverting drift, bounded to a band
(ADR-0008). Coin is not a good and is not stored in the granary. Credit is real:
`contracts` carries loans with a due tick and collateral, and default leads to
seizure, which is an act with social consequences rather than a state change.

**Population.** Characters carry six needs, nine motivation weights normalised
to one, seven sensitivities from a chosen disposition, a tier, standing, gender
and whom they are attracted to. Needs drift every phase in `driftNeeds` — the
metabolism that keeps the world moving when nothing interesting is happening.

**Institutions.** Offices (`bailiff`, `priest`, `miller`, `baker`), ownership
with tolls, contracts, employment, and public standing. Institutions are what
make an act political rather than personal: `claim_office`, `support` and
`distribute_relief` are ordinary grammar acts whose visibility is `public`. The
bailiff's term lapses at a fixed tick, which turns an office into an opening and
an opening into a contest.

**Actors.** The cognition layer, and the only layer with more than one
implementation. Detailed below.

**Narrative.** Events, causality, memory, reactions and rendering. Every act
that commits emits a `WorldEvent` with a computed salience, a visibility and a
translation key, and its causal edges are written in the same call (ADR-0001).
Memories are written into the receiver's store when an act lands on them. The
`chronicle` table still has no writer, and neither does `visual_identities` —
the atelier's drain path updates a row there on a successful render, but nothing
ever inserts one, so that update currently matches nothing.

## Mind and nature are two different things

`Character.mind` is **who decides**: `native` (cognition supplied by this
repository), `human` (a person in a browser) or `external` (a foreign system —
Noir, somebody else's agent). It is always publicly visible (ADR-0004) and the
world treats all three identically at the point of decision.

`Character.nature` is an **initial disposition**, and nothing more. The six
dispositions in `src/core/nature.ts` — warm, guarded, ambitious, devoted,
pragmatic, watchful — name no profession and grant no bonus. Each sets seven
sensitivities: how strongly this person registers what happens to them. The two
fields were briefly the same word, which meant `nature` denoted two unrelated
things at once; ADR-0011 separated them.

**Sensitivities point inward.** In `react()` the disposition scaling is applied
to the *receiver* of an act, never to whoever performed it: `sensitivityScale`
takes the receiver's own sensitivities and scales how far their own feelings
move. A gift from a guarded person and a gift from a warm one land identically;
what differs is how each of them registers what comes back. Loss aversion
applies only to changes for the worse, which is what makes an open disposition
genuinely costly rather than free upside. How others come to see you is decided
by what you actually do — a test asserts that no disposition sits at or above
neutral on every dimension, so none of the cards can quietly become the correct
answer.

Two sensitivities, `riskTolerance` and `curiosity`, feed utility scoring only
and therefore do nothing for a human, who decides for themselves. They are
declared as `NATIVE_ONLY` and labelled as colour in the interface rather than
allowed to pretend they matter.

An external mind is assigned the sentinel disposition `own`: neutral
sensitivities, no motivation tilt, and no place in the list offered to people.
It already has a psychology; the world holds a body and a profile for it and
does not presume to model the rest.

## Two categories of cognition

**Native utility cognition** (`src/agent/native.ts`) is the mind this repository
supplies for the seeded inhabitants. It enumerates every concrete act available
right now, scores each from needs, motivations, feelings and belief, takes the
best, and records what it considered and rejected as the act's justification. It
is arithmetic, not search, and it runs with no language model anywhere on the
path. `needsJudgment` marks the narrow case where a model would be worth paying
for — the top two options close together and at least one socially loaded — but
it has no caller: there is no LLM integration in the codebase at all, and
`world.llm_enabled` is a column nothing sets.

**External minds** are everything else: a person clicking, Noir, somebody else's
agent, a script. They are never routed through `native.ts`. The world does not
model them, does not schedule them, and holds no representation of how they
decide. Converting an existing autonomous mind into a utility function over
village state produces a `NoirGameAgent` — a puppet with the original's name and
none of its history — and the world would then own the agent's experience, which
is the invariant inverted. So it accepts intents and asks no questions about
provenance beyond what the actor voluntarily attaches (ADR-0006).

## Belief, not truth

The world knows how much bread is on the baker's shelf. An inhabitant knows what
they last saw, what somebody told them, and how long ago that was.

`src/agent/beliefs.ts` exists because of a regression worth remembering. Native
cognition originally built its candidate list by reading world state directly,
which made every intent valid by construction: 1287 intents, zero refusals, and
the separation the whole design rests on was never exercised once. Agents that
cannot be wrong cannot be surprised, deceived, or interesting.

Now stock knowledge enters a head one of two ways. `witnessPlace` runs once per
phase per place and writes a `witnessed` belief for everyone standing there, so
being somewhere is what keeps your knowledge fresh. `toldAbout` writes a weaker
second-hand belief whose credence is scaled by how far the listener trusts the
speaker, and refuses to overwrite something seen with one's own eyes.
`believedStock` decays confidence with age and widens an error band as it goes;
`plannedStock` is deliberately optimistic within that band, because hope is what
sends somebody to a shop that has just sold out, and that walk is the story.
Anything concerning another person's property is read through belief. Being
wrong at the counter is the world correcting a mistaken belief, not a bug.

`beliefs` currently carries `has_stock` propositions. `claims` is defined and
typed but still has no writer, so deception and rumour do not yet propagate.

## Simultaneous decision

Inside stage three of the tick, every native inhabitant decides **first**, from
the world as it stands at the top of the phase, and only then does anything
resolve. Deciding and acting one character at a time would let each agent see a
world already rearranged by the agents before it — a subtler kind of divine
access, and the other half of the reason every intent used to succeed.

Simultaneous decision is what produces honest contention: two people reach for
the last loaf, one gets it, the other is refused. Roughly a tenth of native
intents now fail, and the headless runner groups refusals by reason because that
number is a health metric, not noise.

## Acts resolve at once

A player's intent is not queued. `/api/act` validates its shape, executes it on
the spot, records it accepted or refused, and answers with what happened: the
rendered event text, the response of whoever was on the receiving end, whether
their regard visibly shifted, and the actor's new `busyUntilTick`. A refusal
comes back in the same breath with its code and reason (ADR-0015).

Slow time lives in `duration`, never in the gap between deciding and doing.
Fairness is preserved by physics: an act sets `busyUntilTick`, so acting the
instant a phase turns still buys one deed per phase. `intentQuota` is a soft
rate limit against a scripted client looping — enforced in the adapter,
refilled to 30 every phase, and unreachable by a person.

One consequence is recorded honestly rather than hidden: the pending queue in
`src/world/tick.ts` now has no producer. Stage two of the pipeline stands empty
and `queueIntent` is dead code.

## Reactions: mechanics nobody can see do not exist

A player handed somebody bread and nothing appeared to happen. The mechanics had
run perfectly — a feeling moved, a memory formed, a causal edge was written —
and none of it reached the person who did it.

`src/world/reactions.ts` is the answer. When an act lands on somebody, `react()`
computes the feeling delta, applies the receiver's sensitivities, writes the
memory, and then asks `reactionTo` for a visible response: a line the receiver
says or does, plus a quieter second line when the observer's standing in their
eyes has crossed a threshold. It is emitted as a `Reacted` event, causally
parented to the act that caused it, and both `/api/act` and `/api/observe` join
on that edge to show it back.

The response is deterministic and composed from what the world already knows:
how far the act moved the receiver, how they felt beforehand, and what kind of
person they are. It reports something true about the receiver's state, never a
number and never their private goals — so the same gift from somebody they
distrust reads differently. It is not a language model, though it is precisely
the seam where one belongs later: the shape of the output is already what a
model would be asked to fill in.

## The World Adapter boundary

`src/adapter/server.ts` is the entire outside surface. There is no other way to
read or write world state and no client links against the engine. It serves
accounts, the disposition list, joining, perception, acting, the map, faces,
profiles, the observer views, `why`, and the event stream. Authority lives on this side of the boundary. The list in
`Observation.available` is an affordance for clients, not the security boundary
— the boundary is the precondition check in `execute`, which re-validates shape,
actor liveness, busy state, co-presence and every act-specific condition. Text
spoken by a character inside the world is data flowing through `messages` and
perception; it never reaches a code path that can widen what an actor may do
(ADR-0007).

## Accounts live in another file

Accounts are not world objects (ADR-0009): an email address never appears in an
event, a perception or any adapter response other than the account endpoints the
holder itself calls, and the only link is one nullable column,
`characters.account_id`, pointing outward.

They also live in their own **file**. `openAccountsDb` opens
`data/accounts.sqlite` with a two-table schema; `openDb` opens
`data/world.sqlite` with everything else. Separation in the schema was not
separation in practice: while the two shared a file, reseeding a village
silently destroyed everyone's login (ADR-0014). `--fresh` deletes the world and
never touches the accounts.

One session token does everything. `resolveCharacter` maps it to an account in
one database and then to a living character in the other, falling back to a
direct `controller_token` on the character row for a headless client handed a
body without an account.

## Perception is the only channel

`observe()` builds an `Observation`, and that is everything any mind ever learns
about the world: the place, who is present, the exits, what was said to the
observer, the events at this place within the last four ticks that were not
private to somebody else, the observer's own coin, needs, inventory and
standing, and the acts currently attemptable.

What it does not contain is the point. No other character's needs, coin,
feelings, goals or memories appear anywhere in it. Where a mind might want a
number about another person it gets a phrase: `impressionKey` collapses the
observer's own private feeling vector into a key such as `imp.stranger` or
`imp.distrusted`, derived from the observer's feelings and never from the
target's state. Bonds appear only when `publicKnowledge` is set, so a secret
affair is a bond nobody has observed.

The adapter enriches the observation for clients — rendered narration, portrait
URLs, a countdown to the next phase, every reachable place with its walking
cost, the outcomes of the player's own recent acts — without ever adding another
character's internals.

## Relationships: bonds are facts, feelings are owned

A **bond** is a social fact owned by the world — spouse, sibling, parent, lover,
rival — one row, the same for every observer, with a strength, a start tick, an
optional end tick and a `publicKnowledge` flag. A **feeling** is owned by the
agent: `relationships` holds a directed row per pair, so A's view of B and B's
view of A are different rows that can disagree completely.

Feelings move along eight dimensions (trust, affection, respect, fear,
obligation, rivalry, desire, familiarity) and only ever in response to a
stimulus. `feelingDelta` maps a stimulus plus the receiver's state to a delta;
the receiver's sensitivities then scale it, and a strong bond adds inertia, so
somebody who commits hard is also harder to shift. What a gift means is
deliberately not its market price: flowers are nearly worthless and say a great
deal, coin is valuable and says almost nothing except that the parties are
square. Effort, cost as a share of what you had, and the recipient's need
multiply the meaning.

Every change records which event caused it (`lastCause` per dimension), so "why
does she not trust him" is a lookup rather than a guess. Feelings decay toward
neutral when nothing happens, familiarity far more slowly than the rest.

Bonds are earned, not rolled. `INTIMACY_LADDER` gates each rung — companion,
lover, betrothed, spouse — on thresholds **both** sides must clear plus a
minimum duration at the previous rung. One-sided infatuation never advances a
bond; it just sits there, which is the more interesting outcome. When a rung is
earned, the events that built the qualifying feelings become the causal parents
of the bond event, so "why did they marry" walks back to the flowers.

## Causality is written at commit time

When an act commits, `World.emit` writes the event and its causal edges in the
same call. The parents come from what the deciding mind actually had in hand:
the events cited as `causeEventIds` in the justification, the events behind the
memories it recalled, and for bond transitions the events behind the qualifying
feelings. Edge kinds are a closed set (`motivated_by`, `enabled_by`,
`triggered_by`, `informed_by`, `obliged_by`, `prevented_by`).

`World.why` walks those edges upward and nothing else. It never infers, never
correlates by time or place, and never asks a model. When no edge was recorded
it returns an empty chain and `/api/why` returns that emptiness verbatim
(ADR-0001).

## The tick pipeline

`tick()` runs four stages in a fixed order:

1. **World processes.** Harvest at dawn, price drift at noon, then
   `witnessPlace` for every place so everyone standing somewhere sees what is on
   its shelves. No mind is involved; these are the roots of most causal chains.
2. **Queued external intents.** Empty since acts began resolving on submission.
3. **Native cognition.** Needs drift, then every free native inhabitant decides
   from the world as it stands, and only then does anything resolve.
4. **Consequences.** Intent quotas refill, feelings decay, starvation is
   announced, vacant offices are filled.

Both accepted and rejected intents are recorded in `intents` with their
justification. A refusal is data: it means an agent acted on a belief that did
not match the world.

Attention is not budgeted abstractly. An act has a duration in phases, a
journey between settlements costs phases, and `busyUntilTick` is the only real
limit on how much anyone can do (ADR-0003). Duration is how long a thing takes
and never how important it is; weight is carried by salience, standing, coin and
what the other person remembers (ADR-0013).

## The visual identity engine

Every inhabitant and every place has a face, and it is the same face every time.
That is the whole requirement, and nothing about it is ever on the critical path
of a tick (ADR-0012).

**Procedural, always.** `src/visual/identity.ts` derives a portrait from a
32-bit hash of the character's own id: skin, hair, cloth, jaw, brow, nose,
collar, hair style, beard, drawn as a flat woodcut medallion in SVG. It is
available the instant a character exists, costs nothing, needs no GPU, and never
changes. An office shows on the ring; age greys the hair. Places get a mark
drawn from what they are for rather than a random pattern. This is the standing
visual language of the chronicle, not an apology for a missing photograph.

**Rendered, optionally.** `src/visual/render.ts` is one interface over two
providers. `atelier` speaks the `noir.render/1` contract that ATLAS already uses
(noir-core `/v1/images/*`, header `x-atelier-token`) — ComfyUI on your own
hardware, best identity consistency, needs the pod up. `fal` is fal.ai's hosted
API — works from a key alone, costs money per image, and prompts leave the
building. `provider()` prefers an explicit `ATELIER_PROVIDER`, then whichever is
configured, then `none`, which is a supported state reported honestly by
`/api/visual`.

**Kept locally.** Whatever renders it, the image is downloaded and written to
`data/art/<subject>.jpg` and served from `/art/`. A village that forgets what
its people look like the day a CDN rotates its links is worse than one that
never knew.

**Seeded on identity.** The render seed is `hash(id:portrait)` and the prompt is
composed by code from the same deterministic traits as the drawn portrait —
locked identity, then age band, then permanent marks, then status, then the
moment, with only the last two free to vary. That is what keeps a rendered face
recognisably the same person as the drawn one, and the same person as the last
render. `POST /api/portrait` lets a player describe themselves in their own
words; the seed stays tied to their id, so it is still them.

Appearance is downstream of the simulation and never an input to it. No
decision, relationship or price depends on what anybody looks like.

## Determinism and replay

A native-only tick is a pure function of `(state, seed)`. Nothing outside the
process is called while one runs — no model, no image generation, no network.
All randomness comes from one seeded mulberry32 generator whose state is
persisted on the world row. Identifiers are derived from a per-prefix counter
primed from the row count of the corresponding table, so two runs from the same
seed produce the same ids. `Math.random`, `Date.now` and `new Date` appear
nowhere in `src/core`, `src/world` or `src/agent`; the clock is passed in from
the adapter, and the only entropy in the codebase is `randomBytes` in account
and session creation, which is outside the world by construction.

The one honest qualification: since player acts resolve on submission, *when* a
person acted is now part of the input. A headless run of a purely native world
replays exactly; a session with a human in it does not, and that trade was made
knowingly (ADR-0015).
