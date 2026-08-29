# ADR-0013: Travel costs belong to the road

Status: accepted

## Context

Every route in the seeded village carried a cost of one phase, and moving spent
it. A phase is six hours. Walking from the square to the bakery therefore cost
half a day, and a player who wanted to buy bread and then say something to the
baker did the first, was told they were occupied until dusk, and stared at a
locked screen. Crossing the village and crossing the county cannot both cost the
same thing, and if only one of them is allowed to be free it has to be the
short one.

The cause was that the cost of a journey was being counted in doorways.
Breadth-first pathing summed the `phases` of every leg, so the more finely the
village was mapped the more expensive it became to walk across it — the model
punished detail. Worse, the flat per-leg cost had quietly become a way of
saying that going somewhere is a significant act. It is not. It is a walk.

## Decision

A place belongs to a settlement. `places.region` names it, `pathTo` sums the
cost of a leg only when it crosses from one region into another, and `move`
charges exactly that sum to `busyUntilTick`. Inside a settlement, movement is
free: you say where you are going and your character walks there, however many
doorways lie between. Between settlements it is a journey — Meridan Market is
three phases out and three back, so going means being gone, and the village
carries on without you.

The rule this generalises is written at the top of the action grammar and holds
for every verb: **duration is how long the thing actually takes, never how
important it is.** Speaking, handing somebody bread, buying a loaf and crossing
the square are moments and cost nothing. A shift of labour, sleeping and lying
in wait are phases. Founding something that outlives you is a day.

Weight is carried elsewhere and always was: by the salience of the event, by
what it does to standing, by what it costs in coin, and by what the other person
will remember of it. A threat is a grave thing that takes four seconds, and the
world models both facts separately rather than confusing one for the other.

## Consequences

Mapping the village in more detail is now free. Adding a room between two others
does not make the walk longer, so the map can be as fine-grained as the fiction
wants.

Travel becomes a real decision again precisely because it is rare. When a cost
appears it means something: the market town is genuinely elsewhere, and the only
thing that empties a player's afternoon is a thing that should.

A settlement is now a unit of design. Anything added inside `region = 'village'`
is walking distance; anything that should be a journey needs its own region and
a road with a phase cost on it. Founding a new place inherits the founder's
region, so nothing accidentally lands half a day from the square.
