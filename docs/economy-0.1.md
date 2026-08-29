# Economy 0.1 — a monetary constitution

One rule stands above the rest:

> **No coin comes from nothing. Every coin that moves has a payer.**

If a field hand is paid two coin, somebody's purse is two coin lighter. If the
bailiff draws a stipend, the common purse falls. If nobody can pay, the payment
does not happen — it becomes a debt, and a debt is a story. The world never
prints money to make a transaction succeed.

This document is the single place the economy is measured against. Where the
code and this file disagree, one of them is a bug.

## The anchor

**One coin is about one day of staying alive.**

| Thing | Price | Days of food | Coin per day fed |
|---|---|---|---|
| Bread | 1 | 2 | 0.50 |
| Grain (raw) | 0.6 | 1 | 0.60 |
| Ale | 2 | 1 | 2.00 |

Bread is the cheapest way to live, and it is what the wage table is balanced
against. Ale is not food; it is bought for other reasons and priced accordingly.

## Reference wages

These are **market references, not law.** They are what a shift customarily
fetches when nothing unusual is happening. An actual wage is whatever employer
and worker agree to, and after a famine a field may have to offer four because
nobody will go; with ten bakers and one bakery, baking may fetch one and a half.

| Work | Reference | Paid by |
|---|---|---|
| Field hand, carting, labouring | 2 / shift | The landowner, or the common purse on common land |
| Milling | 3 / shift | The miller |
| Baking | 3 / shift | The owner of the bakery |
| Smith | 3 / shift | The owner of the forge |
| Innkeeper | 4 / shift + tips | The owner; tips come from the guests |
| Bailiff | see below | The common purse |

**The unskilled wage is deliberately about four times subsistence in food.** Two
coin buys two loaves, which is four days of eating. That margin is what pays for
everything that is not bread — lodging, ale, clothing, dues, and the small
surplus without which nobody can ever get ahead. Narrow it and the village
starves; widen it and nobody needs anybody.

## Where coin comes from, and where it goes

Every path in the world, and who is on the other side of it.

### It changes hands (conserved)

| Path | From | To |
|---|---|---|
| Wage for a shift | Employer | Worker |
| Buying goods | Buyer | Seller |
| Tips | Guest | Innkeeper personally, never the owner |
| Gift | Giver | Receiver |
| Loan | Creditor | Debtor |
| Repayment with interest | Debtor | Creditor |
| Bribe | Briber | Bribed |
| Theft, robbery | Victim | Thief |
| Inheritance | The dead | Spouse, lover, child, sibling, else the bailiff |
| Dues and levies | Households | Common purse |
| Stipend for an office | Common purse | Office holder |
| A paid service | Client | Provider |

### It leaves the world (declared burns)

Only three, and each is money paid outside the village for things the village
cannot make.

| Path | Why |
|---|---|
| Improving a building | Stone, iron and craftsmen from elsewhere |
| Founding an institution | The same, at greater expense |
| Public works from the treasury | The same, paid by the parish |

Nothing else may destroy coin, and nothing at all may create it.

## The common purse

The village budget, per week, at thirty households:

```
INCOME
  personal dues     0.5 x 30      15.0
  market fee        (not built)      -
  land rent         (not built)      -
  fines             (not built)      -
  share of the mill (not built)      -
                                 ------
                                   15.0

OUTGOINGS
  bailiff's stipend                 5.0
  watch              (not built)      -
  poor relief        (not built)      -
                                 ------
                                    5.0

  surplus                          10.0
```

**The bailiff is paid five coin a week, not five a day.** At five a day the
office would cost thirty-five a week against fifteen in dues, and no village of
this size can carry a full-time official on a household levy. That arithmetic
was checked before the number was chosen rather than discovered afterwards.

The unbuilt lines above are the obvious next revenues, and each one is a
political act with somebody on the other side of it: a market fee is paid by
traders, a land rent by tenants, fines by whoever the bailiff decides.

When the purse cannot pay, the stipend is missed and said aloud. An unpaid
bailiff is a story worth being able to tell.

## Loans

A loan is a contract the world holds and enforces; the terms are for the two
parties to argue about.

- Interest is 10% per week on the principal.
- A twenty-coin loan held a fortnight comes back as twenty-four.
- The debt survives everything except repayment, forgiveness, seizure of the
  security, or the death of the debtor, at which point it passes with the estate.

What makes loans worth having is what a debtor can do besides pay: ask for
more time, borrow from somebody else to pay you, sell something, steal
something, run, or have the debt bought by a third party. Each of those is a
different story and all of them are reachable through acts the grammar already
has.

## Enterprise

A trade only works if the sums work. The bakery is the test case:

```
one shift of baking
  buys      2 flour + 1 wood
  pays      3 coin to the baker
  makes     4 loaves at level 1
```

Four loaves at one coin each is four coin against a wage of three plus the
materials, which does not close. Either a shift makes more loaves, or bread is
dearer, or the baker is paid less — and which of those a world chooses is the
whole character of its economy. **This is currently unbalanced and is the first
thing Economy 0.2 has to settle.**

## Services

A one-off payment for something done rather than made: 1–3 coin for simple work,
3–8 for something few can do. Between adults, paid personal services fall in the
same range and are handled as any other service transaction — a payment from
client to provider, recorded like the rest.

## Ways to get money that are not a wage

The world should not have one road. In the order they are worth building:

1. **Work** — a wage from an employer. *Built.*
2. **Theft and robbery** — property changes hands illegitimately. *Built.*
3. **Inheritance** — it passes to kin. *Built.*
4. **Gift** — someone gives it. *Built.*
5. **Office** — the parish pays you. *Built.*
6. **Trade** — buy low, sell dear. *Built, but barely used.*
7. **Lending** — capital earns. *Built; interest new in 0.1.*
8. **Tips** — a voluntary transfer, and it should depend on how the guest feels
   about the person serving. *Half built: tips exist, the relationship does not
   yet move them.*
9. **Enterprise** — own the bakery rather than work in it. *Ownership exists;
   the sums do not yet close.*
10. **Rent** — own land or a building somebody else uses. *Not built.*
11. **Bounty** — somebody posts a reward. *Not built.*
12. **Dowry, ransom, gambling, partnership, investment.** *Not built.*

## Employment is negotiated, not selected

A profession must never be a button that reads "Baker — 3 coin/day". The
reference table above is what the market usually pays; the contract is what two
people agree:

```
  "Two."
  "Not for two. Three."
  "Two and a half, and every sixth loaf."
```

The world holds the resulting contract and enforces it. What the two of them say
to each other on the way there is exactly where a language model belongs, and
the structured contract is what comes out of the conversation.

## The invariant, as a test

`test/economy.test.ts` runs the world and asserts that the total of every purse,
plus the common purse, changes only by the declared burns. If a coin appears
from nowhere the test fails and names the act that minted it.
