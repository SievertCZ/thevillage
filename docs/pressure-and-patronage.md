# Patronage, shocks, and the world outside the village

**Design. Set by Jan, 2026-08-28, after the day's runs.** Nothing here is built
except where it says so.

The day ended with a measurement that named the problem exactly:

```
Hale holds goods worth 1400 coin
the entire village holds  495 coin
```

His heap could not be sold, because there was nobody to sell it to. Cash was
never the answer — it was never how a village like this worked.

Jan's correction to the fix, and it governs everything below:

> Build it as a general mechanism of patronage, not a special hack for Hale.
> Do not solve "too little money" by adding money. Solve it by letting the
> economy use other forms of exchange and other forms of power.

---

## I. The build order

Jan's, and the order matters — each rests on the one before.

### 1. Wages in kind, as an engine invariant

An employer may discharge an obligation in coin **or in property he actually
owns**. The value is reckoned against the reference price; the *goods* physically
move. Not a special case at one building — the general rule, everywhere a
payment is due.

*Partly built:* the `hire` gate and `pay_wages` now count the whole barn rather
than only what the building itself produces. The rest is not.

### 2. The dependence graph

The world records **who is materially dependent on whom**: employee, tenant,
somebody kept over a long time, a debtor, a member of a household. This is a
relationship the world holds, not a number on a person.

### 3. Standing from patronage — with limits

Not `1 dependent = +X for ever`. It turns on **how many, how deep, how long, and
whether the patron can actually meet what he has taken on.**

Five things that look alike and are not, and the distinction is the whole design:

```
charity        given once, to somebody who needed it
gift           given once, to somebody you like
wage_in_kind   paid for work done
maintenance    paid regularly, and expected
patronage      maintenance, over time, that people have come to depend on
```

> Hale feeds three farmhands, two tenant families and an old relative, and has
> for forty days. **That is patronage.**
>
> Hale hands out a hundred portions of meat once. **That is generosity.**

Patronage arises from repetition and dependence, and from nothing else.

### 4. The tally — credit in kind

> "Take two loaves today. After the harvest you owe me three shifts."

Which is not only economics. It is memory, obligation, negotiation, cheating,
forgiveness, resentment and political weight, all at once — and it multiplies
the effective money supply without minting a coin.

---

## II. Two corrections that make it real

### Meat must not become the new coin

560 portions is 1120 day-meals *by our own values*, and that is correct
accounting — but if all of it is instantly usable then we have not fixed the
cash shortage, we have replaced coin with meat.

Meat should have **keeping, storage, curing, and carriage.** Which turns out to
be the opportunity rather than the obstacle:

> Hale has enormous wealth. To turn it into POWER he needs people, a store,
> salt or a smokehouse, transport, and somebody to distribute it.

So he builds a smokehouse, or hires a man to hand out meat to his household and
his farmhands. The wealth becomes an *enterprise*, which is what wealth is.

### Patronage cuts both ways

The people he feeds gain:

```
dependency ↑   gratitude ↑   loyalty ↑   obligation ↑
```

and also:

```
resentment ↑   fear ↑   desire_for_independence ↑
```

So Hale can become a beloved patron **or a hated feudal lord**, out of the same
mechanism and the same generosity. That is emergent politics.

And a patron carries **obligations**, not just a bonus. Ten dependents expect
food, work, protection, help in a bad month, sometimes a loan, and to be stood
up for in a quarrel. **If Hale fails them in a famine, his standing falls faster
than if he had never had a client at all.**

Which gives the rule the whole thing turns on:

> **Power is not what you own. Power is how many people depend on what you own —
> and whether you can carry their dependence over time.**

---

## III. World shocks

Jan's larger correction, and it reframes what we have been doing all day:

> We keep testing whether the system can produce a *reasonable* village. The
> real game will not be an optimised model. It will be players doing irrational
> things, Noir with her own aims, natives, conflict, manipulation, hoarding,
> sabotage, chaos, and random blows from outside.
>
> **World must not be designed for the ideal case. It must be robust against the
> non-ideal one.**

So a third layer beside economy and society: **environmental pressure.**

Not scripted events. **Probabilistic processes bound to the state of the world.**

Hail is not `random < 0.05 → -30% grain`. It depends on season, weather, region,
crop stage, whether the field is protected, what the weather did before. And the
result is not binary:

```
North Field lost 18% of the crop
South Field lost 62%
```

One man is suddenly rich because his field survived, another is ruined, the price
of grain rises, and the patron with a full granary acquires enormous influence.

### Illness, the same way

Not `character gets illness`, but:

```
exposure + condition + age + nutrition + crowding + season + chance
  -> probability of infection
```

And it need not kill. It can take a week of work:

```
condition ↓   work capacity ↓   movement ↓   willingness ↓
food need ↑   income ↓          dependence on others ↑
```

A man cannot work for a week, falls into debt, a neighbour brings him food and a
relationship forms — or his master lets him go. Far more interesting than −20 HP.

### Plague as an emergent epidemic, not a boss

```
infected -> proximity -> transmission -> incubation -> symptoms -> recovery or death
```

And people may **flee, isolate, close the inn, bar travellers, tend the sick,
loot empty houses, raise prices, pray, or ignore it.** A bailiff may act: close
the market, restrict entry, spend the common purse on care — each with an
economic and a social consequence.

### The catalogue

drought · flood · hail · hard winter · late frost · fire · crop disease ·
livestock disease · a fouled well · forest fire · storm damage

**And the rule that governs all of them:**

> A shock must never be a number. It must damage **specific things**, and by
> doing so change what **specific people** can do.

Not `famine: food production −30%` but:

```
hail damages South Field
  -> Hale loses 220 sacks of standing crop
  -> his workers are paid less in kind
  -> bread runs short
  -> the price rises
  -> Bela opens the parish store
  -> Mara needs more wood and flour
  -> poor households borrow
  -> debts grow
  -> political tension
```

That is history rather than a modifier.

### Partly foreseeable, and survivable

> "The sky looks bad."

A player may act on it and does not know whether the hail will come. Which gives
information, experience and preparation real value.

And every improvement acquires a second meaning — not `+20% output` but
**resilience**:

```
granary   -> famine        well      -> drought
better roof -> storm       drainage  -> flood
a healer  -> mortality     quarantine -> spread ↓ but trade ↓
a shelter -> livestock losses
```

---

## IV. War, and the world above the village

The most interesting pressure, because it is not natural: it ties a larger world
to personal fates inside this one.

> A royal messenger has come. The manor asks for six men. They march in four days.

And the world must now resolve **six specific people.**

### Not `-6 population`

The man taken is:

> Hale Dorn, 31. Owns a field, married, employs two, owes eight coin, has a
> courtship going on quietly on the side, and his family holds the grain.

So his going means: a field with nobody minding it, workers with no patron, a
family short of its income, a debt that still stands, a woman left at home,
production falling, and relationships carrying on without him.

**And in half a year he may come back. Or not.**

### Who goes is politics, not a die roll

The manor sets a quota; **the bailiff makes the list.** Instantly:

He may send the poor. He may shield his own kin. He may take a bribe. He may
send his rival. Or he may draw lots honestly.

And a player may **volunteer, run, hide, bribe the bailiff, find a substitute,
beg a patron for protection, or feign illness.** Noir the same, by her own
reasons. Which is the moment `bribe_threshold` finally means something.

### The war goes on off the map

A conscript is never deleted:

```
away:
  reason: military_service
  army:   Royal Levy
  since:  day 183
```

And news arrives:

> "The company was seen on the north road."
> "Word of a battle at the ford."
> "Pell Ordo is wounded."
> "Nothing is known of Hale."

That last one is the best of them. **The world knows Hale is alive. The village
does not.**

### Coming back is more interesting than going

He may return whole, wounded, ill, with money, with plunder, with nothing, with
higher standing, changed, with a new friend or a new enemy.

And meanwhile his wife may have taken over the holding, somebody else may be
working his field, his debt may have been sold, his sweetheart may have found
somebody, the bailiff may have seized his property.

```
"This is my field."
"It was. You were gone three years."
```

A story nobody wrote.

### Four intensities

| | What reaches the village |
|---|---|
| distant war | taxes, prices, levies |
| near war | refugees, shortages, wounded, troops passing |
| war in the region | requisition of grain, horses and carts; closed roads; brigands |
| the village itself | people flee, hide stores, defend it; buildings damaged |

And here every system meets:

> The bailiff spent the money on a fountain instead of the granary two years ago.
> It was a political joke at the time. Now the army comes, takes half the grain,
> and there is no reserve.
>
> **A decision two years old has a consequence.**

---

## V. Outside World Pressure

The general form. We need not simulate a kingdom person by person — a slower
macro layer is enough, one that produces pressures on the village we do simulate
in detail:

```
weather · disease · war · politics · migration · trade conditions
```

Then World stops turning in a closed dish.

And it answers the objection directly: Hale may hold 560 portions and a plan to
become a patron — and the next day the king's messenger comes and Hale is one of
the six.

**His optimal strategy has just ended. The world goes on.**

---

## VI. The governing rule

> **World is not there to keep a balance. It is there to create conditions in
> which balance has to be found again and again.**

---

## What is built, and what is not

| | State |
|---|---|
| Ten castes, anchored in person-years of subsistence | **built** |
| Money as ceiling, property and company as floor | **built** |
| Wages in kind from the whole barn, not just the building's output | **built** |
| Standing counts dependents | built, and **it does not fire** — see below |
| The five kinds distinguished (charity/gift/wage/maintenance/patronage) | not built |
| Dependence graph | not built |
| Patron's obligations, and failing them | not built |
| Resentment and desire for independence from dependence | not built |
| Meat: keeping, storage, curing, carriage | not built |
| The tally | not built |
| Weather, hail, drought, illness, plague | not built |
| Buildings as resilience rather than output | not built |
| War, levy, `away`, news, return | not built |

**The measured reason standing-from-dependents does not fire:**

```
Hale: STATUS 0.039   POWER 0.039   ->   urge to keep people 0.09
```

Motivations are normalised across so many axes that each one is too small to
steer anything. The mechanism is right; the lever it was hung on does not exist.
That is a separate defect and it blocks this whole design — **nothing driven by
`motivation` can work until it is fixed.**
