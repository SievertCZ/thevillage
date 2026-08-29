# ADR-0006: External minds keep their own cognition

Status: accepted

## Context

The obvious way to put an existing autonomous mind — Noir, or anyone else's
agent — into a simulated world is to give it a game-side adapter: a class that
reads world state, scores the available acts, and picks one. Call it
`NoirGameAgent`. It is the standard integration and it is a trap.

What that class produces is not the original mind in a village. It is a new,
much smaller mind wearing the original's name. Its decisions come from the
world's utility function over the world's state; its history is the world's
history; its memory is the world's memory. The thing that made the original
worth putting in the world — that it has its own history, its own way of
deciding, its own store of what it has been through — is precisely what the
adapter discards. The world would then own the agent's experience, which
inverts the invariant the whole system is built on.

The same reasoning applies in the other direction. If the world copies an
external mind's memories in so it can reason about them, it has taken custody of
somebody else's experience, and it will drift out of sync with the original the
moment either side updates.

## Decision

The world accepts intents and does not care how they were reached. There is no
cognition module for `external` inhabitants, no scoring function, no scheduler
entry, no model of their internals. `tick()` skips every non-native character in
its cognition stage; those bodies act only when their mind posts to `/api/act`.

An external mind may attach `externalReasonRefs` to an intent: a `source` label
and up to twelve opaque reference strings pointing into its own reasoning store.
The world writes them into the intent's justification and never dereferences
them, never fetches them, never interprets them and never stores their content.

`Justification.decidedBy` records which category decided — `utility`, `llm`,
`human` or `external` — so an audit can join both perspectives afterwards
without either memory having been merged into the other.

## Consequences

An audit of "why did Noir do that" needs two systems: the world supplies the
act, its effects and its causal parents; the external system supplies what its
references point at. Neither can answer alone, and that is the correct shape.
Nobody has to trust a copy.

The world cannot reason about an external inhabitant's motives, predict them, or
fill in for them when they are silent. A silent external body simply does
nothing, and the standing-orders idea for offline actors (`stewardMode` on the
character row) is unimplemented.

The protocol stays small. Everything an external mind needs is perception in and
intents out, which is also why a person in a browser and a foreign agent can
share exactly the same endpoints. This is the ADR that most constrains future
features: any proposal that requires the world to know how an external mind
thinks is refused by this decision.
