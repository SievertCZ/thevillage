# ADR-0016 — The Living Village is a social-causality simulation

- **Status:** accepted · **Date:** 2026-09-01 · **Decided by:** Jan Zítko
- **Governs:** `src/agent/beliefs.ts`, `src/world/relationships.ts`, `src/world/goals.ts`,
  `src/world/perception.ts`, `src/agent/speech.ts`, `src/llm/qwen.ts`, and the shape of
  every feature proposed from here on
- **Evidence:** a six-agent architecture survey of the tree at 2026-09-01, plus play
  ([docs/social-causality-architecture.md](../social-causality-architecture.md))

## Decision

**The Living Village is a social-causality simulation, not a quest system.**

Its canonical loop is:

    CHARACTER -> DESIRE -> ACTION -> WITNESS -> CLAIM -> BELIEF ->
    RELATIONSHIP -> REACTION -> CONSEQUENCE -> MEMORY -> new DESIRE

The player enters that loop at any point as one person inside it. Chronicle, gossip,
model-written speech, relationships, elections, infidelity and reputation are not
separate features to be built beside one another. They are expressions of this one
system, and a proposal that cannot be placed on the loop does not belong in the world.

## Context

The world can already do a great deal. Sixty-three verbs, an eight-dimension relationship
vector, a witness model that genuinely withholds what a character did not see, elections
that run, crimes that leave suspicion, a ladder from a first remark to a marriage. And yet
it plays inert.

The survey found why, and it is not a missing feature. It is that two links of the loop are
not attached at all.

**`goalId` is null in 100 % of intents** — 4964 of 4964 in a measured run. The `goals`
table (`src/core/db.ts:304`) has no writer and no reader. `decide()` is an argmax over
whatever the room affords this phase. Nobody in the village does anything *in order to*
get something, and no want survives the tick that produced it. Twenty-seven people stood
for bailiff in one run and not one campaigning act passed between them.

**`recallAbout` runs after the winner is chosen** (`src/agent/native.ts:2495`). Memory
decorates a decision it did not make. The loop's last arrow — MEMORY back to DESIRE — has
never existed.

And the middle of the loop is missing its subject: `claims` has no writer anywhere in
`src/`, there is no verb for lying, retelling copies a statement's value and confidence
verbatim so nothing distorts, and 645 of 645 beliefs in a measured run are `witnessed`
with not one `told`. The `gossip` handler is complete and was driven successfully by a
probe — `src/agent/native.ts` simply never proposes it, so it has never fired in the
world's history.

The alternative on the table was the ordinary one: keep adding features — more verbs, more
panels, a quest or two to give the player something to do. That would have made the
inertness worse, because it treats the symptom. A player does not feel a world is alive
because there is more of it. They feel it when somebody wants something, acts on it, is
seen, is talked about, and is treated differently afterwards.

## Consequences

**The principal architectural gap is MEMORY → DESIRE, and secondarily CLAIM.** Work is
ordered by which link it attaches, not by which feature it completes.

Concretely:

- The `goals` table stops being dead storage and becomes what a want IS: an object with a
  motivation, a target, an urgency and a lifetime, opened by a planner and closed by the
  world. `Justification.goalId` gets set in `decide()`, which also gives the causal graph
  an intention to point at and the speech dossier something true to say.
- `claims` becomes a first-class table, not an empty one. A statement carries who said it,
  who they had it from, how sure they are, and how sure the hearer became — and it degrades
  as it travels.
- Native minds may propose `gossip`. Until they can, a village cannot talk about anybody.
- Every new mechanic states which station of the loop it serves. One that serves none is
  refused, however good it is.

**Three invariants bind every implementation of this decision.** They are stated in full,
with the code that enforces them, in
[docs/social-causality-architecture.md](../social-causality-architecture.md):

1. **World owns reality; agents own experience** (ADR-0002). The world owns what happened
   and who could see it. A mind owns what it thinks is true. Neither reads the other's side.
2. **The LLM never authors world truth.** The engine is truth, memory and belief are what a
   character thinks is true, character and goals are why they act, and the model supplies
   only how a person says it. A model may write *"if you knew what things have been like
   lately…"*; it may not invent that a man is unfaithful when no claim to that effect
   exists. Model output that becomes a stored row is where this invariant is lost, so every
   such write is named and justified.
3. **Claims, beliefs and facts are three different things** (ADR-0002 extended). A fact is
   in `truth`. A belief is one character's confidence in a proposition. A claim is a
   statement somebody made, with a source and a credence, which may be false and may be a
   lie. Collapsing any two of them collapses the village into an oracle.
4. **An NPC and the player obey the same world mechanics** (ADR-0007). Both act through the
   same closed action grammar, under the same preconditions, and the world cannot tell them
   apart at the point of decision. Nothing may be offered to a human that a native mind
   could not also reach.

**What this decision rules out**, permanently and not just for now: authored quests, scripted
plot, and any player privilege the AI inhabitants lack. A quest mints value outside the
economy and needs a path around `execute`; a script poisons `/api/why`, which answers what
actually caused what; a privilege makes the player a different kind of thing from the people
around them, which is precisely what the world is built not to be.

## Supersedes

Nothing. This decision names what the earlier ADRs were already circling — ADR-0002
(truth versus belief), ADR-0006 (external minds keep their own cognition) and ADR-0007
(authority is server-side) are all consequences of it, written before it was stated.
