# Economy & Life Constitution 0.1

The rules every mechanic in this world must obey. Not a price list — a price
list is downstream of this. Where a mechanic and this document disagree, the
mechanic is wrong.

It exists because we were about to have ten systems each using slightly
different money.

---

## I. The three laws

**1. No coin comes from nothing.**
Every coin that moves has a payer whose purse is lighter by exactly what the
receiver's is heavier. If nobody can pay, the payment does not happen: it
becomes a debt, and a debt is a story. The world never mints money to make a
transaction succeed.

**2. Every coin has an origin and every transaction has a counterparty.**
Wages come from a master's purse. Field work on common land is paid by the
parish. Tips come from the guest. Theft moves coin from one purse to another and
creates none. "Work produces coin" is not a rule this world has.

**3. Every spending may have a social consequence.**
Money is not an accounting entry. Where it went, who saw, and what you say
about it afterwards are all part of the world.

Only three acts may destroy coin, and each pays somebody outside the village
for something the village cannot make: improving a building, founding an
institution, and public works. Nothing else. `test/economy.test.ts` proves it
over thirty days and names the act if it ever fails.

---

## II. The anchor

**One coin is about one day of staying alive.**

| Thing | Price | Days of food | Coin per day fed |
|---|---|---|---|
| Bread | 1 | 2 | 0.50 |
| Grain, raw | 0.6 | 1 | 0.60 |
| Ale | 2 | 1 | 2.00 |

Bread is the cheapest way to live and is the unit everything else is measured
in. Ale is not food; it is bought for other reasons.

**Unskilled work pays about four times subsistence.** Two coin a shift buys two
loaves, which is four days of eating. The surplus is what pays for lodging,
ale, clothing, dues, and the small margin without which nobody ever gets ahead.
Narrow it and the village starves. Widen it and nobody needs anybody.

---

## III. Reference wages, not wage law

| Work | Reference | Paid by |
|---|---|---|
| Field hand, carting, labouring | 2 | Landowner, or the parish on common land |
| Milling, baking, smithing | 3 | The owner of the works |
| Innkeeper | 4 + tips | The owner; tips from the guests |
| Companionship, personal service | 3–5, set by the provider | The client |
| Specialised service | 3–8 | Whoever commissioned it |
| Bailiff | 5 a week | The common purse |

**These are what a shift customarily fetches, not what it must fetch.** After a
famine a field may have to offer four because nobody will go. With ten bakers
and one bakery, baking may fetch one and a half. The labour market must be
allowed to form.

**A profession is never a button.** There is no "Baker — 3/day" to click. There
is a bakery that needs a baker, and two people who have to agree:

> "Two."
> "Not for two. Three."
> "Two and a half, and every sixth loaf."

The world holds the contract that comes out of it. The conversation on the way
there is exactly where a language model belongs.

---

## IV. The purse is an object

**Money is not a number on an account. A character carries it.**

```
PURSE
  owner       whose it is
  coins       what is in it
  capacity    how much it will hold
  condition   worn purses lose coins
  location    on them, or somewhere it was left
```

Coin may sit in a purse, in a chest at home, in a business till, in the parish
chest, in somebody else's hands, or hidden somewhere in the world. Which of
those it is in decides what can happen to it.

This is what makes an evening dangerous and a decision real. Walk into the
tavern with forty coin and you are carrying forty coin. Leave thirty-five at
home and you are not. Own a business and you need a strong box. Grow rich and
you may need somebody to watch it.

And it produces the best kind of story this world can tell:

> You went out with twenty-seven. Two for ale, three for a meal, four for
> company. You were drunk. Somebody lifted six. The purse was worn and you shed
> a few more on the way home. You wake with four.
>
> Your wife asks where the money went.
>
> **The world knows. She does not.** You can say you were robbed — and you were,
> partly. She may believe you, or ask somebody who saw you, or hear it from the
> innkeeper three days later.

Economy, the physical world, intimacy, relationships, information, a lie, memory
and reputation, all in one evening, and nobody wrote a quest.

---

## V. Ways to come by money

The world must not have one road.

| Path | Status |
|---|---|
| Wage from an employer | built |
| Theft and robbery | built |
| Inheritance — spouse, lover, child, sibling, else the bailiff | built |
| Gift | built |
| An office, paid by the parish | built |
| Trade: buy low, sell dear | built, barely used |
| Lending, and interest on it | built |
| Tips, voluntary, and they should depend on how the guest feels | half built |
| Enterprise: own the works rather than labour in it | ownership built, sums do not close |
| Rent on land or a building | not built |
| A service, one-off | not built |
| A posted bounty | not built |
| Dowry, ransom, gambling, partnership, investment | not built |

---

## VI. Loans

A loan is a contract the world holds and enforces; the terms are for the two
parties to argue about. Interest is 10% a week. Twenty coin held a fortnight
comes back as twenty-four.

What makes lending worth having is everything a debtor can do besides pay: ask
for more time, borrow from a third party to pay you, sell something, steal
something, run, or have the debt bought by somebody else. Each is a different
story and all are reachable through acts the grammar already has.

---

## VII. Intimacy

**Intimacy is not a resource. It is a social event that is sometimes also an
economic transaction.** It belongs to the relationship engine first and the
economy second, and a mechanic that treats it the other way round is wrong.

### The ladder

```
flirt → court → kiss → intimacy
```

Every rung requires **two adults** and **the willingness of both**, checked at
the moment, from feelings that were earned through things that actually
happened. A rung cannot be bought, skipped, or forced by score.

**The world does not depict the act.** What it simulates is what follows from
it, which is the part that matters:

```
intimacy → a stronger bond
         → or regret
         → or something to keep quiet
         → or a child
         → or jealousy in a third person
         → or gossip, and then reputation
```

Which of those, and in what mixture, comes from who these two people are, what
else is true about them, and who saw.

### Attraction is derived, never declared

"Drawn to" is a preference, not a matchmaker and not a switch. Attraction is
computed from preference **and** familiarity, affection, standing, shared
experience, and what each of them is like. A preference makes something
possible. Nothing makes it happen.

### Paid company

A recognised occupation, priced like any other service (3–5 customarily, set by
the provider), and **the provider is a full inhabitant, not a vending machine.**
They may:

- set their own price, and a different one for a different client
- refuse a particular person, for a reason of their own
- raise the price, lower it, or stop doing this work
- come to feel something for a regular, and stop treating it as trade

That autonomy is not a scruple bolted on. It is what makes the occupation
generate stories instead of transactions.

> Elara works the tavern for two a shift and sometimes offers company for three
> to five. She turns one man away because she cannot stand him. She charges
> another less than she should. In time she stops thinking of him as a client.
> Somebody notices. His wife knows the innkeeper.

### A house of that kind is a normal business

Owner, staff, prices, running costs, reputation, clientele — like a tavern or a
bakery. Its services enter the economy and the relationship engine at once. The
house takes a share; the worker keeps theirs; the client pays in real coin from
a real purse.

Its reputation is **local and divided**, and that is the point:

> "I would never set foot in that house."
> "You will learn more there than at the town hall."

Which makes it the other thing it is: **an information hub.** People drink
there. People say things they would not say in the square. What is heard there
travels — client → worker → innkeeper → Maya → Noir — and changes a little at
every hop, exactly like any other rumour.

### External minds

**The world never assigns intimate behaviour to a mind that brought its own.**
Noir, and any external agent, is offered the same capabilities and the same
situations as anybody else. Whether she flirts, forms an attachment, refuses
one, or takes no interest in any of it is a decision of her own cognition. The
world provides the room; it does not provide the inclination.

The same holds for a human player. The world never acts on this for you.

---

## VIII. The common purse

```
INCOME per week
  personal dues     0.5 x 30 households      15.0
  market fee                             not built
  land rent                              not built
  fines                                  not built
  share of the mill                      not built
                                         ------
                                           15.0

OUTGOINGS per week
  bailiff's stipend                          5.0
  the watch                              not built
  poor relief                            not built
                                         ------
                                            5.0
  surplus                                   10.0
```

The stipend is **five a week, not five a day** — five a day would cost
thirty-five against fifteen in, and no village of thirty households carries a
full-time official on a household levy. The sum was checked before the number
was chosen, and `test/economy.test.ts` fails if anybody changes one without the
other.

When the purse cannot pay, the stipend is missed and said aloud. An unpaid
bailiff is a story worth being able to tell. The surplus is what a bailiff can
build with, which is what makes an election worth contesting.

---

## IX. What this constitution does not yet cover

Stated plainly so nobody mistakes silence for a decision.

- **The bakery's sums do not close.** A shift buys 2 flour and 1 wood, pays the
  baker 3, and makes 4 loaves at 1 coin. Either a shift makes more loaves,
  bread is dearer, or the baker is paid less. Economy 0.2 must settle it.
- **The purse is still a number.** Section IV describes what it must become.
- **Nothing charges rent**, so owning land earns nothing but the toll.
- **Tips do not yet depend on the relationship**, which is half the reason tips
  exist.
- **Attraction is not yet derived** as section VII requires; the preference
  still does more work than it should.
- **Nobody is elected**, so the parish has no bailiff and never levies. In a
  150-day run: no bailiff, no tax, nothing built.
- **Trade barely happens.** In that same run: 92 thefts, 45 sales, and one
  single purchase. Money moves mostly by being taken.

Those last two are the honest state of the economy as of this writing, and they
are the first work of Economy 0.2.
