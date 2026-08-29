# ADR-0008: Prices live in a band

Status: accepted

## Context

The first version of the economy let owners price freely and let scarcity push
prices up without limit. In a seven-day test run grain reached 17 coin from a
reference of about 2. The loop was simple and entirely predictable in hindsight:
the mill was short of grain, so the owner raised the price; the raise happened
every phase because nothing stopped it; the higher price meant fewer sales,
which meant stock stayed low, which justified another raise. By day four nobody
could buy food and the village was doing nothing but starving.

The interesting outcome of a shortage is an argument at the bakery, an accusation
against the miller, a relief distribution, a contested office. Hyperinflation is
not an interesting outcome; it is a feedback loop eating the simulation, and it
crowds out every social mechanic the world was built for. Unbounded positive
feedback is the most common way a world like this destroys itself.

## Decision

Every price row carries a `reference` — what the good is normally worth in that
place — alongside its current `price`. `World.setPrice` clamps any write to
between 0.4x and 3x the reference and rounds to one decimal, so no path, whether
an owner's act or the world's own drift, can leave the band.

The world's price process at noon is mean-reverting rather than directional. Low
stock pulls the target above the reference, a glut pulls it below, and otherwise
the target is the reference itself; the price moves a quarter of the way toward
that target. Left alone, prices return to normal.

Owner-initiated changes are rate-limited: `prices.last_change_tick` records when
an actor last moved a good's price, and native cognition will not propose
another change for that good within four ticks — one world day. It also declines
to raise a price already at 2.4x its reference.

## Consequences

A shortage still bites. Bread at three times normal is expensive enough that a
poor character cannot eat, which is the pressure the world wants, and it is
bounded enough that the village keeps functioning while the pressure plays out
socially.

The band is a designed constraint on a simulated economy, not an emergent one.
It is stated here rather than buried so that nobody later removes it as an
artificial limit without understanding what it prevents.

The rate limit lives in native cognition rather than in the engine, so an
external mind that posts `set_price` every phase is bounded by the band but not
by the cadence. If that becomes a problem the limit belongs in the `set_price`
handler, where it would apply to every kind of mind equally.
