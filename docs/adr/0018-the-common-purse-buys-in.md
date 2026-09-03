# ADR-0018 — The common purse buys in, and a purse follows standing

- **Status:** accepted · **Date:** 2026-09-03 · **Decided by:** Jan Zítko
- **Governs:** `parishBuysIn` in `src/world/tick.ts`, `startingPurse` in `src/seed/village.ts`,
  the `lend` candidate in `src/agent/native.ts`, the `meat` price rows in the seed
- **Evidence:** `scripts/century.ts` on seeds 777 and 20260827, 2026-09-03; the treasury
  trace on `data/century-777.sqlite` (787 of 1 018 coin in the treasury by year six, thirty-three
  dead with nought in their purses)

## Decision

Three things, one economy:

1. **The parish buys grain with the common purse** whenever the store is short of a
   winter's sacks and the treasury is above its reserve — at the granary's price, from whoever
   holds more than a fortnight of their own eating. Nobody decides it; it is the parish keeping
   its rule, as relief already is. Coin that came in as dues, levy and store sales goes back out
   to the man with the field, who pays the hands.
2. **A starting purse follows standing.** A floor by tier (a labourer a week's bread, a
   householder a month, a notable a season) plus working capital for every place a person owns;
   the authored number wins where it is higher. The village opens with ~1 940 coin instead of
   1 018, and no landowner opens with eight.
3. **Hunger is a reason to lend.** Native minds offer credit to a starving neighbour, not only
   to a trusted one who is short; the interest already in `contracts` makes a creditor who cares
   for wealth over faith what a village calls a usurer. No new mechanism.

And, decided the same day: **meat has a price** (café and town rows), because a good with no
row cannot be sold and a native mind does not price it.

## Context

Births were fixed in the morning (`docs/adr/0016` step 1 of the century plan) and the village
still died: seed 777 went 34 → 25 → 15 → 8 → 2 in six years, seed 20260827 32 → 13. The cause
was not the fields' capacity — 700 sacks a season is the design — but that the fields were
worked at a quarter of it, because the farmers could not pay wages. On 777 the money had gone
into the treasury and the only way out was a bailiff commissioning a better chapel. On 20260827
the living held 974 coin and the farmers still opened with 8 and 22.

The owner's words: *"if hunger is worst, the bailiff can buy into the granary and give out of it
from the money that comes in from taxes"* and *"give every inhabitant coin at the start
according to their standing — not everyone twenty — and there will be more money in the
village."*

## Consequences

- The treasury is a flow, not a sink: `ParishBought` is a public event beside `ReliefGiven`.
- The first law (coin is conserved) is untouched; the seed simply opens with more of it.
- **The acceptance test is not a flawless century.** The owner, the same evening: *"it need
  not be perfect - players will be in it, changing the game; the ideal is that the village
  survives on its own for perhaps fifteen to twenty-five years, and in that time so many
  variables enter that it may die of famine, or players may father children on each other
  who enter the game as new characters."* So `scripts/century.ts` is read against that: an
  unattended village lives **15-25 years**, with births > 0 and deaths of age possible; a
  famine is a legitimate ending, not a defect. Measured, not assumed.
- Nothing here is a social mechanism; ADR-0016 §6a's moratorium stands.
