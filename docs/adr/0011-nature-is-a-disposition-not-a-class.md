# ADR-0011: Nature is a disposition, not a class

Status: accepted

## Context

The first onboarding screen asked a new player to pick a "Character" from six
cards: Open-hearted, Merchant, Proud, Quiet, Cunning, Devoted. Three problems
followed from that.

**It named professions.** "Merchant" is not a personality. It is an outcome —
something a person becomes by trading, keeping contracts and building a name
for it. Offering it as a starting card hands out at registration the very thing
the world is supposed to produce through play.

**It worked as a buff.** Each card carried a trait vector, and those traits
scaled how strongly *other people's* feelings moved in response to the holder's
acts. A warm character's gift produced more affection in the recipient than an
identical gift from a cold one. That is a percentage bonus wearing a
personality as a costume, and it means the registration screen, not the player's
behaviour, decides how the village comes to feel about them.

**It flattened external minds.** An external inhabitant — Noir, or somebody
else's agent — arrives with an identity, a memory and motives of its own.
Recording it as `archetype: 'warm'` compresses all of that into one of our
cards and starts the slide toward a `NoirGameAgent`, which ADR-0006 exists to
prevent.

A fourth, smaller problem: the field holding `native | human | external` was
also called `nature`, so the word meant two unrelated things at once.

## Decision

`nature` now means an initial disposition, and only that. The mind-type field is
renamed to `mind`.

The six dispositions — warm, guarded, ambitious, devoted, pragmatic, watchful —
name no profession and grant no bonus. Each sets a handful of *sensitivities*:
how strongly this person registers what happens to them.

Two rules keep it honest.

**Sensitivities point inward.** They scale how the holder's own feelings move,
never how appealing they are to others. A gift from a guarded person and a gift
from a warm one land identically on the recipient; what differs is how each of
them registers what comes back. How others come to see you is decided by what
you actually do.

**Every disposition costs something.** Opening quickly means being wounded more
deeply. Committing hard makes it harder to walk away from something bad. A test
asserts that no disposition sits at or above neutral on every dimension, so no
card can quietly become the correct answer.

Two sensitivities — risk tolerance and curiosity — feed utility scoring and
therefore do nothing for a human player, who decides for themselves. They are
labelled as colour in the interface rather than allowed to pretend they matter.

An external mind is assigned the sentinel disposition `own`: neutral
sensitivities, no motivation tilt, and no place in the list offered to people.
The world holds a body and a profile for it and does not presume to model the
rest.

Every newcomer starts with the same coin and the same bread, whatever they
picked. A disposition is not a head start.

## Consequences

- Roles must now emerge from behaviour. Nothing in the data model blocks a
  future reputation layer that lets the village start calling somebody a miller
  because they run the mill.
- A mistyped disposition is refused with the list of valid ones rather than
  silently substituted, so nobody receives a character they did not choose.
- The rename touched every file that referenced `nature` as a mind type. The
  database column is `mind`; existing worlds are not migrated, because at this
  stage worlds are disposable.
- Sensitivities are an initial condition and are expected to drift with
  experience. Nothing in this decision makes them permanent.
