# Content Canon 0.1 — how a thing comes into this world

**Status:** binding. **Set by:** Jan, 2026-08-28. **Applies to:** every building, every
person, every item, whether seeded, grown in play, added from the administration, or
created by an external mind.

Nothing enters this world unowned, unpriced, or without a use. If a mechanic and this
document disagree, the mechanic is wrong.

The rule exists because content that arrives without these fields is content that cannot
participate: a building nobody owns mints money, a person without a caste has no social
position to lose, and an item with no purpose is a number in a bag.

---

## I. Every object has an owner, and the owner changes

**No building exists without somebody who receives its income.** Not a flag, not a
convenience — the owner is *whose purse the takings land in*, and it is the reason the
building is worth having at all. An ownerless place was quietly minting money for weeks
before anybody noticed, because a sale with no seller pays out of a purse that does not
exist.

Ownership is **not permanent**. It moves by sale, by inheritance, by seizure for debt, by
a parish confiscation after a conviction, by abandonment when the owner dies with no heir.
Every transfer is an event with a cause, and it is on the record.

```
OBJECT
  owner        whose it is now, and who takes the income
  ownerSince    when it last changed hands
  level         how far it has been built up
  region        where it stands
  toll          the owner's share of what is worked there
```

## II. Objects improve, and improvement costs real materials

A building rises in level by **wood, stone and coin** — never by coin alone, because a
village that can buy a mill into existence has no reason to fell a tree or quarry a stone.
Materials must be carried there by somebody.

**A higher level must not simply make things dearer.** That is the trap, and it is worth
naming: if level multiplies price, then improving buildings inflates the whole economy and
one rich owner drags every price in the village up behind him. So level buys, in order of
preference:

1. **More on offer** — a level-3 bakery sells bread *and* pastries *and* pies; a level-3
   house of company offers more than a level-1 one.
2. **More throughput** — more work slots, more produced per shift, more stock on the shelf.
3. **Quality, which may be priced higher** — and this is capped: a building's level may
   move its prices by at most **±25%** against the reference price. Beyond that, level must
   express itself as range or volume, never as a number on a price tag.

The constitution's price band still binds absolutely: 0.7–2.0× reference, 4× only under
real village-wide scarcity. Level moves within that band; it does not lift it.

## III. Every person has a position, and a price

Each inhabitant carries:

| Field | What it is |
|---|---|
| `nature` | disposition — an initial condition, never a destiny |
| `name`, `age`, `gender` | who they are |
| **`caste`** | where they stand in the village: `parish` · `landed` · `trade` · `labour` · `outcast` |
| `standing` | what people currently think of them, which moves |
| **`bribePrice`** | what it would take to turn them, derived |
| **`companyPrice`** | what they ask for their company, derived, and theirs to set |

**Caste is a starting position, not a ceiling.** A labourer who accumulates ties, property
and income rises; a landowner convicted of theft falls. Movement between castes is an
event with a cause.

### Prices are derived, never typed in

Both prices **rise as the person develops** — and development means, precisely:

```
      social ties        how many people know, trust and are bound to them
   +  property           what they own, and what it earns
   +  income             what comes in each week
   +  standing           what the village thinks
   +  office             whether they hold one
   =  what they are worth, and therefore what it costs to reach them
```

A nobody can be bought for a few coin because a few coin is a lot to them and they have
little to lose. A woman with a house, a trade, three people who would defend her and the
bailiff's ear is expensive to bribe and expensive to insult — not because a number was
raised, but because she now has something to lose.

**`companyPrice` is a floor she sets, never a price the world charges.** The provider may
name a different figure for a different man, refuse him entirely for a reason of her own,
or — having come to feel something — stop treating it as trade at all. That autonomy is
the whole difference between an occupation that makes stories and a vending machine that
makes transactions. It is enforced in `test/intimacy.test.ts`.

## IV. The image set

Every object and every person carries a **dataset of images**, generated on creation and
extensible afterwards.

**An object gets three:**

| Slot | Shown when |
|---|---|
| `exterior` | on the map, in the place header, when you arrive |
| `interior` | when you are inside it |
| `improved` | once it has risen a level |

**A person gets four:**

| Slot | Shown when |
|---|---|
| `portrait` | the ordinary close view — lists, the scene, their sheet |
| `full` | their sheet, and wherever they stand at length |
| `undress` | private, adults only, and only where the situation actually reached it |
| `risen` | once their standing or wealth has climbed a band |

Two constraints on the third slot, and they are not negotiable: **adults only**, and it is
reachable only through a situation both people actually consented to in the world. It is a
state of dress, not an act; the world does not depict acts. See the constitution, §VII.

### The set is extensible, and that is the point

The three and the four are a **minimum, not a maximum**. From the administration — and
through the API — any building or person may be given further images, each bound to the
event that reveals it:

```
IMAGE
  subjectKind   place | character | item
  subjectId     which one
  slot          a name: 'exterior', 'undress', 'winter', 'after_the_fire', anything
  url           where it lives
  showWhen      the condition that reveals it - an event type, a level, a bond,
                a season, a state
  addedBy       who put it there: seed | admin | noir | claude
```

`showWhen` is what makes this a content system rather than an art folder. A picture that
appears when the mill burns down is a piece of storytelling; the same picture in a gallery
is decoration.

## V. Items have purposes, and the purposes form a graph

**No item exists without a use.** Every good is a node, and the edges are what can be done
with it. This is the graph, and it is data rather than code so it can be extended without
a release:

```
  stone   ──quarry──▶  building materials ──▶ raising a level
  wood    ──fell────▶  fuel for the oven, and building materials
  water   ──draw────▶  bread, ale, drinking, and it must be CARRIED
  grain   ──mill────▶  flour
  flour   + water + wood ──bake──▶ bread
  grain   + water ──brew──▶ ale
  ore     ──smelt───▶ iron ──forge──▶ tools, knife
  knife   ──▶ the kitchen, or somebody's ribs
  flowers ──▶ given, and that is the whole of it
```

Two rules make the graph mean something:

1. **Water comes from somewhere.** A well or the stream, and somebody has to fetch it. A
   bakery without water does not bake, and that is a real reason to walk somewhere.
2. **An item's purposes may be several, and they may disagree.** A knife is a kitchen tool
   and a weapon, and which it is depends entirely on who is holding it and why. An item
   with one use is a token; an item with two is a decision.

### Adding to the graph

A purpose is a row, not a patch:

```
PURPOSE
  good        what it is
  verb        what you do with it: build | burn | mill | bake | brew | forge | drink | arm | give
  inputs      what else it takes
  outputs     what comes of it
  where       the kind of place it can be done
  addedBy     seed | admin | noir | claude
```

## VI. External minds may create, under the same rules

Noir, and any other external mind, reaches this through the API — and may both **found
things from outside** and **make them from inside the world as an ordinary inhabitant**.

```
POST /api/content/place      a building: owner required, level, materials to improve
POST /api/content/character  a person: caste, nature, derived prices
POST /api/content/item       a good, and at least one purpose
POST /api/content/purpose    a new edge in the graph
POST /api/content/image      an image, its slot, and what reveals it
```

Every one of them obeys this document. An external mind gets no exemption: a place it
founds still needs an owner whose purse takes the income, an item it invents still needs a
purpose, and a person it adds still has a caste and derived prices. **Creation is subject
to the same physics as everything else** — founding costs materials and coin from a real
purse, and it is an event with a cause, an actor and a record.

That is the whole design in one line: an external mind is offered the same world as
everybody else, with more reach and no more licence.

---

## VII. What is built, and what is not

Recorded honestly so nothing here is mistaken for a promise already kept.

| | State |
|---|---|
| Owner on every place, income to the owner | **built** |
| Ownership transfer by inheritance and seizure | **built** |
| Level, improvement by coin + wood + tools | **built** |
| Improvement requiring stone, carried there | not built |
| Level as range and throughput rather than price | partly — throughput yes, range no |
| ±25% price cap from level | not built |
| Caste | not built |
| Derived `bribePrice` / `companyPrice` | partly — company price is derived at the moment of asking, not stored |
| Image slots `exterior` / `interior` / `improved` | not built — one image per place today |
| Image slots `portrait` / `full` / `undress` / `risen` | not built — one portrait per person today |
| `showWhen` conditional reveals | not built |
| Water as a good, drawn from a well and carried | not built |
| Stone as a good | not built |
| Purpose graph as data | not built — recipes are code today |
| Content API for admin and external minds | not built |

Sections V and VI are the next work.
