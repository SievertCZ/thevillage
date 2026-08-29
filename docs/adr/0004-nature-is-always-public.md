# ADR-0004: An inhabitant's nature is always public

Status: accepted

## Context

A world containing people, native AI inhabitants and external autonomous minds
has an obvious tempting mechanic: hide which is which and let the uncertainty do
the work. Somebody is charming you in the tavern — are they a person? That is a
Turing test with a village attached, and it is a cheap kind of interest.

It is also the wrong kind. Concealing the category makes every interaction a
guessing game about the substrate rather than about the person, and it makes the
world dishonest in a way that has consequences outside the fiction: a human
player deceived about who they have grown attached to has a real grievance, and
the project has no business manufacturing that.

There is a second reason. The invariant of this world is that every significant
inhabitant may bring its own mind. That claim can only be inspected if it is
visible which minds are which.

## Decision

`Character.nature` is one of `native`, `human` or `external`, and it is always
publicly visible. It appears on every entry in `Observation.present`, in the
observer view, and in the response to `/api/join`. There is no mechanism to hide
it, forge it or change it after the fact, and none should be added.

The uncertainty the world does trade in is entirely different: whether what
somebody says is true, whether a promise will be kept, whether a gift means what
it appears to mean, whether the accusation is honest. That uncertainty is about
conduct and lives in claims, promises, deception and reputation. It is never
about what kind of mind you are talking to.

## Consequences

Trust in the village is built the way it is built anywhere: on what somebody has
done, not on what they are. The relationship model supports this directly, since
feelings move only in response to events.

Clients must render nature, and the bundled browser client does so as a tag on
every person in the room. A client that hid it would be misrepresenting the
world.

Native inhabitants cannot be passed off as players and external minds cannot
pretend to be locals. Nothing is lost that the project wanted: the interesting
question was never "is this a bot", it was "is this one lying to me".
