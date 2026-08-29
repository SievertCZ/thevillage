# ADR-0015: Acts resolve at once

Status: accepted

## Context

`POST /api/act` used to validate the shape of an intent, push it onto a pending
queue, and answer `202` with the tick at which it would resolve. The engine
drained that queue at the top of the next tick. The reasoning was orderly: one
world, one place where state changes, everything resolved in a fixed sequence.

It produced the worst experience the project has had. A player hands somebody
bread. Nothing moves. Nothing is said. The loaf is still in their hands, the
screen is unchanged, and the only way to learn what came of it is to wait — at
the default pace, an hour — and then read an event list. Whether the act was
even accepted arrived later still, through the observer endpoint, which is an
admin view an external mind is not supposed to be reading. Refusals were
recorded honestly and were invisible to the only party who needed them.

The mistake was conflating two different kinds of slowness. A world that moves
slowly is the point of the design: it is what makes travel, work and waiting for
somebody mean anything. A gap between deciding and doing is not slowness, it is
latency, and it teaches a player that their acts do not connect to anything.

## Decision

An intent submitted through the adapter executes immediately. `/api/act` builds
the intent, calls `execute` on the spot, records it accepted or refused, and
answers with what happened: the rendered event text, the response of whoever was
on the receiving end, whether that person's regard for the actor visibly
shifted, and the actor's new `busyUntilTick`. A refusal comes back in the same
breath, with its code and reason, rather than being discoverable through an
admin view.

Slow time stays where it belongs: in `duration`. Travel between settlements
(ADR-0013), a shift of labour, sleeping, founding something — those occupy the
body for phases, and that is the only thing that makes an act take real time.

Fairness is preserved by physics, not by the queue. An act sets `busyUntilTick`,
so a player who acts the instant a phase turns still gets one deed per phase,
exactly like a native inhabitant deciding at the top of the tick. `intentQuota`
remains a soft rate limit against a scripted client looping; it is enforced in
the adapter, refills every phase, and a person will never reach it. Acting
faster is not a strategy, because there is nothing to be first for.

This only works because the receiving end answers. `src/world/reactions.ts`
turns the emotional consequence of an act into a visible line in the same phase,
composed deterministically from the receiver's own feelings. Without it,
immediate resolution would return a confirmation and nothing more. Mechanics
nobody can see do not exist, and a reply from the person you just handed bread
to is the smallest honest proof that the act landed.

## Consequences

The pending queue in `src/world/tick.ts` no longer has a producer. Stage two of
the tick pipeline stands empty, and the ordering rule it existed to enforce —
external intents before native ones — is now moot, because an external act
resolves before the tick that would have carried it.

Two acts in the same phase can now interleave with native cognition in an order
that depends on wall-clock arrival. That is a real change: the world is no
longer a pure function of `(state, seed, queued intents)` when a human is
playing, because when a person acted is now part of the input. Replay of a
purely native run is unaffected.

Refusals become a first-class channel. An external mind learns at once that it
was wrong about the world, which is the whole value of the belief layer, and it
learns it without reading an endpoint meant for the observer.
