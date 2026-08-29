# ADR-0002: Truth and belief are separate tables

Status: accepted

## Context

If agents read world state directly, information stops being a resource.
Everyone knows the granary is empty the instant it is empty, nobody has any
reason to ask anyone anything, a lie is impossible because it is contradicted by
the reader's own access to the truth, and the political layer of the village
collapses into arithmetic over shared facts.

The alternative is to make knowing something a separate act from it being true.
That requires two stores, not one field with a confidence attached, because a
single store invites exactly the shortcut it is meant to prevent.

## Decision

`propositions` names the things that can be true or false: who owns what, who
owes whom, who stole, who took a bribe, who wants an office, who is starving.
`truth` holds the world's value for a proposition and is written only by the
engine. `beliefs` holds one row per character per proposition with a value, an
`error` range, a `confidence`, a `source` (`witnessed`, `told`, `inferred`,
`rumor`, `seeded`) and the character who was the source.

Agents read beliefs. Agents do not read truth. Numeric beliefs are held as a
range rather than an exact figure: observation and enquiry narrow the range, and
that narrowing is what makes asking someone a question worth a phase.

## Consequences

Deception becomes structurally possible. A `Claim` can assert a value its
speaker does not believe, and it can travel with a hop count, degrading as it
goes. Being lied to has the largest single negative effect in the feeling model
because truth has to be worth something for a lie to cost anything.

Two exceptions to the rule exist in the current code and are stated rather than
hidden. The `accuse` handler reads `truth` to decide whether an accusation is
true or false — that is the engine adjudicating, not an agent peeking. Native
cognition reads its own `wants_office` proposition before declaring for a vacant
office; it is a public fact about itself, but it is still a direct read of
`truth` from a decision path, and it is the one place the rule is bent.

The belief half is not yet exercised. `beliefs` and `claims` are defined, typed
and indexed, but nothing writes to them, so rumour propagation and deception are
specified and not implemented. Until they are, agents act on what they perceive
and remember, and the separation buys design room rather than behaviour.
