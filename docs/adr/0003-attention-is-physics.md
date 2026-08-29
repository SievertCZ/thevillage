# ADR-0003: Attention is physics, not a thinking cap

Status: accepted

## Context

An earlier draft gave every character an abstract initiative budget: so many
actions per day, decremented on use. It was there to stop a fast client from
dominating the world and to keep native inhabitants from acting constantly.

It solves neither problem well and creates a worse one. An abstract cap is a cap
on thinking, and the whole premise of the project is that an inhabitant may
bring its own mind. Telling an external agent it has used up its allowance of
deliberation is exactly the kind of leash that turns a participant into a game
piece. The cap also produces nonsense at the world level: a character with
budget left can cross the village and back in the time another one spends
standing still, because the budget is not attached to anything physical.

## Decision

There is no abstract cap on thinking. The limits are the limits of being
somewhere, doing something, for a length of time.

Every action in the grammar has a `duration` in phases. When an act commits,
`execute` sets the actor's `busyUntilTick` to the current tick plus that
duration, and every later intent from that actor is refused with `busy` until
the tick arrives. Travel costs phases: a route has a `phases` cost and moving
consumes it. Acts marked `requiresCoPresence` — speaking, gifting, courting,
threatening, teaching, bribing, lending — are refused unless the target is in
the same place. Nobody is in two places at once, and nothing happens
instantaneously.

`intentQuota` remains on the character row purely as an anti-abuse rate limit
against a protocol client firing a thousand intents a second. It is not a game
mechanic and it does not constrain native inhabitants, who are constrained by
time.

## Consequences

Being present somewhere is a real cost, which makes place matter and makes
crossing the village a decision. A mind that thinks for an hour before acting is
not penalised for thinking; it is only subject to the same clock as everyone
else once it acts.

Rate at which a client can act is bounded by the tick, not by a counter, so
"acting faster" is not a strategy. What ordering fairness remains is handled in
the tick pipeline, where external intents resolve before native ones.

`intentQuota` is stored (12 for seeded inhabitants, 60 for joined ones) but no
code currently enforces it. That is a missing rate limiter, not a missing game
rule, and it should be implemented in the adapter rather than in the engine.
