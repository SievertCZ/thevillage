# What the seasons and the granary need wired

**Actor:** Claude Code (`actor_type: claude`) · **Source:** claude · **Project:** Living Village / World
**Scope of the work:** `src/world/seasons.ts`, `src/world/granary.ts` (new), `test/seasons.test.ts` (new),
this document. Nothing else was touched. Everything below is a request for
`engine.ts`, `tick.ts`, `grammar.ts`, `native.ts`, `i18n/index.ts`, `perception.ts`
and `server.ts`, which are yours.

`node --no-warnings --test test/economy.test.ts test/onboarding.test.ts test/bonds.test.ts test/paid-company.test.ts`
— **56/56 pass, unchanged.** `test/seasons.test.ts` adds 21.

---

## 0. Read this first: I wired it in a scratch copy and measured it

Everything below was tried before it was written down. I copied the repo to a
scratch directory, applied the whole of sections 2–5, and ran 44 days (two
game-years, seed 20260827) against the same 44 days of `main`. **Do not apply
these changes in the order they are numbered.** The measurements say why.

### 0.1 The season does not currently exist

`tick.ts → worldProcesses`, the block commented *"Harvest once a day at dawn"*,
adds `6 + rng.int(4)` sacks per farm per day **straight into the owner's
inventory, out of nothing, every day of the year.** Measured on `main`:

```
grain minted by the daily Harvest process   658 sacks over two game-years
   of which minted IN WINTER                337        <- the fields bear nothing
shifts worked on the two fields             231
the seasonal crop those shifts drew on      1400        (2 x 700)
grain lying in the village at day 44         520
starved                                        9  of 34
thefts                                       186
```

Thirty percent of the village's food is counterfeit and **half the counterfeit
arrives in the season that is supposed to be empty.** `turnTheYear` has been
correct since it was written and has never once mattered.

### 0.2 Removing it, on its own, kills the village

I removed it and measured. Starvation went from **9 to 27 of 34.** That is not a
reason to keep it. It is the counterfeit revealing what it was covering:

```
                                     main   -harvest   +hands   +hands+urgency
starved of 34                           9         27       20        20
grain still lying about at day 44     520         180       69       375
farm shifts refused for want of room    ?        140       38         —
```

Two real defects were underneath, and both are mine to state:

**`work_slots: 3` is a pre-seasonal number.** When a field bore a little every
day for ever, three hands was a sensible cap: the work spread over twenty-two
days and nobody was in a hurry. The whole year's crop must now come off the
ground inside **eleven** days. The two fields refused **140 shifts for want of
room** and a third of the crop was standing when the frost took it.
→ `harvestHands(hectares)` in `seasons.ts`, two a hectare, fourteen places on
the seeded seven. `advanceClearing` already sets `work_slots` from it when a
hectare is broken, so the eighth hectare buys two more places as well as a
hundred more sacks. **`src/seed/village.ts` must seed
`slots: harvestHands(hectares)` on both farms — that is a one-line change in
somebody else's file and it is the single highest-value line in this document.**

**A shift in a field was worth what it produced and nothing else**, which is
right in a world with no calendar. The corn will not be there after the frost.
→ `harvestUrgency(tick, yieldPool, yieldCap)` in `seasons.ts`, and one term in
`native.ts`'s `work` candidate (§5.7). With both fixes the crop is actually
lifted: 375 sacks in the village at day 44 against 180 without them.

### 0.3 And what is left is not a food problem at all

With the crop lifted, still 20 starved. Here is who was holding the grain on the
day they died:

```
who holds the grain, day 44
   175   Dren Coll
   172   Hale Dorn
     5   Nym Prosk
     5   Bela Ruskin
     5   Pia Lang
     ...
```

**The two landowners held 347 of the village's 375 sacks while twenty people
starved to death around them.** They take a 45% toll on every gleaned shift, and
they never sell, never store, never give. That is not a production failure and
the granary cannot fix it, because a man with no grain has nothing to store and
a man with three hundred sacks has no reason to.

This is exactly Jan's point about power made visible — *a landowner with full
stores has power over a labourer with none* — and the world currently has no
channel through which that power is ever exercised: no rent, no wage in kind,
no forced sale, no relief that reaches, and a bread chain that still does not
run (3 bakery shifts in 44 days). `leverageOver` (§5, last part) measures the
fact. Something has to act on it.

### 0.4 But the season is now what kills, and that is the point

Deaths by day, with the season fixed:

```
d20  d24  d29  d30  d35  d36  d37  d38  d39  d41
 2    1    1    1    1    3    2    2    1    6
```

Winter runs days 12–22 and 34–44. **Fifteen of the twenty deaths fall inside a
winter, and six of them on the last day before the thaw.** Before this work
starvation was scattered through the year and meant nothing. It now has a
shape, and the shape is a calendar. That is the system working; §0.3 is the next
piece of work, and it is not in these files.

### 0.5 So: the order to apply this in

1. `harvestHands` into the seed's `work_slots`, and `harvestUrgency` into
   `native.ts` (§5.7). **Both before touching the daily harvest.**
2. Delete the counterfeit harvest (§0.6 below).
3. The granary verbs and the native candidates that use them (§3–§5).
4. Then §0.3 — rent, or wages in kind, or a landowner who sells — which is
   somebody else's work and the thing that decides whether any of this shows.

### 0.6 The block to delete

The harvest is now the `work` verb drawing on `places.yield_pool`, which
`turnTheYear` sows once a year and empties at the frost. If you want to keep a
trickle for the owner's own share, gate it on both the season **and the pool**:

```ts
if (time.phase === 'dawn' && seasonAt(world.tick) === 'growing') {
  for (const place of world.places()) {
    if (place.kind !== 'farm' || !place.ownerId) continue;
    // Never more than the field actually holds. This is the whole invariant.
    const qty = Math.min(place.yieldPool, Math.round(place.hectares * 0.5));
    if (qty <= 0) continue;
    run(world.db, 'UPDATE places SET yield_pool = MAX(0, yield_pool - ?) WHERE id = ?', qty, place.id);
    world.addStock(place.ownerId, 'grain', qty);
    …
  }
}
```

The invariant, in one line: **no grain enters the world except out of
`yield_pool`, and `yield_pool` is written only by `turnTheYear`.**

---

## 1. What is already built, and what calls it

Two modules, both self-contained, both creating their own tables via
`CREATE TABLE IF NOT EXISTS` from inside themselves. **No change to
`src/core/db.ts` is needed or wanted.**

| Table | Owner module | What it holds |
|---|---|---|
| `granary_stores` | `granary.ts` | `(place, owner, good) → qty`. `owner = 'parish'` is the common store. |
| `granary_ledger` | `granary.ts` | every sack in or out, and on whose word. Append-only. |
| `field_quality` | `seasons.ts` | a field's level, and the water carried to it this year. |
| `clearings` | `seasons.ts` | ground being broken or improved, and how far along it is. |

`clearings` **holds no coin** — the patron pays shift by shift out of his own
purse — so `test/economy.test.ts`'s `totalCoin()` needs no change and coin
conservation is proven in `test/seasons.test.ts` for both clearing and
improving.

---

## 2. `tick.ts` — five calls

### 2.1 Say the year turned

`turnTheYear` already returns a report and `tick.ts` throws it away. It now
returns `{ turned, sown, lost, fields[] }`, and every field carries `level`,
`effectiveLevel`, `waterLaid`, `waterWanted`, `crop` and `forgone`.

```ts
const turn = turnTheYear(world.db, world.tick);
if (turn?.turned === 'sown') {
  world.emit({
    type: 'Sown', placeId: null, visibility: 'public', salience: 0.7, process: true,
    textKey: 'ev.sown', textParams: { qty: turn.sown },
    payload: { fields: turn.fields },
  });
  // The one that makes a farmer angry: he paid for the ditching and nobody
  // carried the water, so his level-three field gave a level-one crop.
  for (const f of turn.fields) {
    if (f.forgone <= 0) continue;
    world.emit({
      type: 'FieldRanDry', placeId: f.placeId, visibility: 'public', salience: 0.55, process: true,
      textKey: 'ev.fieldRanDry',
      textParams: { place: f.name, qty: f.forgone, water: f.waterWanted - f.waterLaid },
    });
  }
} else if (turn?.turned === 'shut') {
  world.emit({
    type: 'FieldsShut', placeId: null, visibility: 'public', salience: 0.8, process: true,
    textKey: 'ev.fieldsShut', textParams: { qty: turn.lost },
  });
}
```

`FieldsShut` is the single most important line the village will ever read: it
is the moment everybody finds out whether they put enough by.

### 2.2 Spoilage, once a day at dawn

This is the arithmetic that makes a granary worth its fee, and until both halves
run, hoarding at home is strictly better than storing.

```ts
if (time.phase === 'dawn' && world.tick > 0) {
  // Under a roof.
  for (const p of world.places()) {
    if (p.kind !== 'granary') continue;
    for (const s of spoilStored(world.db, p.id, p.level, world.tick)) {
      // Worth an event only when it is worth noticing.
      if (s.lost >= 1) world.emit({ type: 'Spoiled', placeId: p.id, … });
    }
  }
  // Under a bed. Three times the loss, and this is the half that does the work.
  for (const r of all<{ owner_id: string; good: string; qty: number }>(
    world.db,
    "SELECT owner_id, good, qty FROM inventory WHERE good IN ('grain','flour','bread') AND qty > 0",
  )) {
    const lost = looseSpoilage(r.qty);
    if (lost > 0) world.addStock(r.owner_id, r.good as Good, -lost);
  }
}
```

`SPOIL_LOOSE_PER_DAY = 0.02` against `spoilageRate(1) = 0.006`. Over an eleven-day
winter that is a fifth of a private hoard against four hundredths of a stored
one. Proven in *"grain keeps far better under a roof than under a bed"*.

### 2.3 The price of a sack has a season

In the noon price-drift block, one line. `seasonalPriceTarget` clamps into the
constitution's band itself, so this cannot widen what the constitution allows:

```ts
- const target = reference * pull;
+ const target = seasonalPriceTarget(world.tick, r.good, reference, scarce) * pull;
```

(`scarce` is already computed a few lines below — move it up.) Measured: grain in
August targets **0.49**, in February **0.74**, both inside `[0.42, 1.20]`. Proven
in *"grain in February is dearer than grain in August"*.

### 2.4 The parish opens the store

Once a day in winter, if the parish has anything and anybody is near the edge.
This is poor relief, and it is the half of the office that makes the levy
bearable:

```ts
if (time.phase === 'noon' && seasonAt(world.tick) === 'winter') {
  const bailiff = one<{ id: string; office: string; place_id: string }>(
    world.db, "SELECT id, office, place_id FROM characters WHERE office = 'bailiff' AND alive = 1",
  );
  const gran = world.places().find((p) => p.kind === 'granary');
  if (bailiff && gran && parishStore(world.db, gran.id, 'grain') >= 1) {
    const out = distributeParishRelief(world.db, {
      placeId: gran.id, keeperId: gran.ownerId, actorId: bailiff.id,
      office: bailiff.office, tick: world.tick, cap: 8,
    });
    for (const f of out.fed) { /* emit ReliefGiven, and react() a gratitude */ }
    if (out.fed.length > 0) world.addStanding(bailiff.id, 0.06);
  }
}
```

Note it is deliberately **not** automatic charity: `reliefRoll` returns nobody
outside winter, and skips anybody who has three days of food of their own.
A parish that feeds people in July has nothing in February.

### 2.5 Abandoned work

```ts
for (const c of stalledClearings(world.db, world.tick)) {
  // A half-dug ditch is a visible fact about a man's affairs, and everybody
  // who walks past it knows he over-reached.
  world.emit({ type: 'WorkStalled', placeId: c.placeId, actorId: c.patronId, … });
}
```

---

## 3. `grammar.ts` — four new verbs

```ts
// Bringing the harvest in. A moment: you are standing at the door with sacks.
{ type: 'store',       duration: 0, params: [G('good'), N('qty')],
  visibility: 'local',  weight: 0.2,  requiresCoPresence: false, hintKey: 'act.store',       group: 'economic' },
// Taking it out again. Public, because being seen at the granary door in
// February is exactly the sort of thing a village notices.
{ type: 'withdraw',    duration: 0, params: [G('good'), N('qty'), C('whose', true)],
  visibility: 'local',  weight: 0.25, requiresCoPresence: false, hintKey: 'act.withdraw',    group: 'economic' },
// Commissioning the work. The act is a moment; the WORK is `shifts` of `work`.
{ type: 'clear_land',  duration: 0, params: [T('kind', true)],
  visibility: 'public', weight: 0.75, requiresCoPresence: false, hintKey: 'act.clear_land',  group: 'creative' },
// Filling the ditches. What a level-two field costs every single spring.
{ type: 'water_field', duration: 0, params: [N('qty', true)],
  visibility: 'local',  weight: 0.1,  requiresCoPresence: false, hintKey: 'act.water_field', group: 'physical' },
```

All four are duration 0 on the rule already in `grammar.ts`: duration is *how
long the thing actually takes*. Carrying sacks the last ten yards into a
granary is a moment; the shift that filled them was `work`, and the fortnight
that breaks a hectare is twelve shifts of `work`.

---

## 4. `engine.ts` — four handlers and two amendments

### 4.1 `store`

```ts
store: ({ world, actor, intent, salience, causes }) => {
  const place = world.place(actor.placeId);
  if (!place || place.kind !== 'granary') {
    return { ok: false, code: 'no_granary', reason: 'There is nowhere here to put it.' };
  }
  const res = deposit(world.db, {
    placeId: place.id, level: place.level, keeperId: place.ownerId,
    actorId: actor.id, good: String(intent.params.good) as Good,
    qty: num(intent.params.qty, 1), tick: world.tick,
  });
  if (!res.ok) return { ok: false, code: res.code, reason: res.reason };
  // The keeper's fee and the parish's tithe are already taken and already in
  // the ledger; the handler only has to say so.
  …emit 'Stored' { qty: res.credited, fee: res.fee, tithe: res.tithe, free: res.free }
}
```

**Refusal codes:** `not_storable`, `nothing`, `no_stock`, `full`.
`full` is the one that matters: it is the granary telling the village to widen
it, and `publicPlaces()` in `estate.ts` already lists `granary`, so the bailiff
can already act on it.

### 4.2 `withdraw`

```ts
withdraw: ({ world, actor, intent, … }) => {
  const place = world.place(actor.placeId);
  if (!place || place.kind !== 'granary') return { ok: false, code: 'no_granary', … };
  const ownerId = intent.params.whose ? String(intent.params.whose) : actor.id;
  const res = withdraw(world.db, {
    placeId: place.id, keeperId: place.ownerId, actorId: actor.id, ownerId,
    office: actor.office, good: …, qty: …, tick: world.tick,
  });
  if (!res.ok) return { ok: false, code: res.code, reason: res.reason };
  …emit 'Withdrew' { qty: res.qty, standing: res.standing, whose: ownerId }
}
```

`mayWithdraw` is the whole politics in one function and it is worth reading:
your own store is yours; the parish store is the **office** to open and not the
keeper; and **the keeper has no title at all to what is under his roof**, which
is the promise a granary has to make before anybody will use one.

Make the event **`visibility: 'local'` and salience ≥ 0.3.** A man opening his
store in February is a fact the village should be able to see, because it is the
fact that tells everybody who has and who has not.

### 4.3 `clear_land`

```ts
clear_land: ({ world, actor, intent, salience, causes }) => {
  const place = world.place(actor.placeId);
  if (!place) return { ok: false, code: 'no_place', reason: 'Nowhere.' };
  const kind = intent.params.kind === 'level' ? 'level' : 'hectare';
  const res = commissionClearing(world.db, {
    placeId: place.id, patronId: actor.id, kind, tick: world.tick,
  });
  if (!res.ok) return { ok: false, code: res.code, reason: res.reason };
  // Stone and timber are already out of his store and into the ground; the
  // wages are NOT escrowed and are paid shift by shift.
  …emit 'GroundBroken' {
    clearing: res.clearing.id, kind, shifts: res.cost.shifts, wage: res.cost.wage,
    stone: res.cost.stone, wood: res.cost.wood,
  }
}
```

**Refusal codes:** `not_a_field`, `not_owner`, `already_under_way`, `at_best`,
`no_patron`, `no_materials`, `no_wages`.

`not_owner` is a design decision, not an oversight: the hectare that comes out
of this is part of somebody's field, and improving another man's land without
his leave is a claim, not a favour. Anybody who wants a field bigger and does
not own it has the roads that already exist — buy it, or **lend the owner the
money**, which is `lend` and works today.

### 4.4 `water_field`

```ts
water_field: ({ world, actor, intent, … }) => {
  const place = world.place(actor.placeId);
  const res = layWater(world.db, {
    placeId: place.id, actorId: actor.id, qty: num(intent.params.qty, 99), tick: world.tick,
  });
  …emit 'Watered' { laid: res.laid, total: res.total, wanted: res.wanted }
}
```

### 4.5 Amendment — `work` on ground that is being broken

In the `work` handler, **immediately after the parish-commission block and
before `employmentOf`**. A clearing and a parish commission can never collide:
`public_works` only ever opens on `granary / square / church / library / park`,
and a clearing only ever on a `farm`.

```ts
const clearing = openClearingAt(world.db, place.id);
if (clearing) {
  const shift = workAClearingShift(world.db, {
    clearingId: clearing.id, workerId: actor.id, tick: world.tick,
  });
  if (!shift.ok) return { ok: false, code: shift.code, reason: shift.reason };
  workedAShift(world.db, actor, world.tick);
  const eventId = world.emit({
    type: shift.finished ? 'GroundCleared' : 'WorkedTheClearing',
    placeId: place.id, actorId: actor.id, targetId: clearing.patronId,
    visibility: 'local', salience: shift.finished ? 0.8 : salience,
    textKey: shift.finished ? 'ev.groundCleared' : 'ev.workedTheClearing',
    textParams: { actor: actor.name, place: place.name, coin: shift.paid,
                  done: shift.done, need: shift.need },
    payload: { clearing: clearing.id, ...shift },
  }, causes);
  return ok(eventId, …);
}
```

This is deliberately modelled on the parish commission — that block is the
working example of paid multi-shift labour in this world. **The interesting
difference is that the payer is a man and not a parish**, so the purse can be
empty: `patron_broke` stops the work rather than cancelling it, and the ditch
stays half dug until he has money again. It is also the one place in the village
where a stranger with a strong back can earn without asking anybody's leave
first, which is a small labour market of its own.

### 4.6 Amendment — `steal` at a granary

Once grain lives in `granary_stores`, `steal` finds nothing: it reads the
place-owner's **inventory**, and the sacks are not there. It must reach for the
store instead, and the crime it leaves behind is a better one — the evidence is
written down, permanent, and only needs somebody to look at the book.

```ts
if (place.kind === 'granary') {
  // Take from whoever has most under this roof, and never from yourself.
  const mark = heldAt(world.db, place.id)
    .filter((h) => h.good === good && h.ownerId !== actor.id)
    .sort((a, b) => b.qty - a.qty)[0];
  if (!mark) return { ok: false, code: 'no_stock', reason: `No ${good} here.` };
  const took = pilfer(world.db, {
    placeId: place.id, actorId: actor.id, ownerId: mark.ownerId,
    good, qty, tick: world.tick, level: place.level,
  });
  if (took.qty < 1) return { ok: false, code: 'no_stock', … };
  // The scene's own evidence, and then the ledger's, which is higher.
  const evidence = Math.max(
    evidenceLeft(place.kind, world.time().phase, here.length, false),
    took.evidence,
  );
  const victimId = mark.ownerId === PARISH ? bailiffId : mark.ownerId;
  … recordTheft / suspectOf exactly as now
}
```

Stealing from the **parish** store is worth its own text key: it is not a theft
from a man, it is a theft from everybody, and the village should hear it that
way.

### 4.7 Amendment — `distribute_relief` may draw on the common store

The verb exists and gives from the actor's own inventory. When the actor holds
an office and is standing in a granary, it should draw on the parish store
first — otherwise a bailiff can only be generous with his own bread and the
common store is decoration:

```ts
if (actor.office !== 'none' && place?.kind === 'granary') {
  const out = distributeParishRelief(world.db, {
    placeId: place.id, keeperId: place.ownerId, actorId: actor.id,
    office: actor.office, tick: world.tick, cap: qty,
  });
  if (out.fed.length > 0) { …emit, react() each recipient, return }
}
// otherwise fall through to the existing own-inventory path
```

---

## 5. `native.ts` — seven candidates

Without these the verbs exist and nobody ever chooses them, which is the same
failure `electOffices` had for three weeks.

```ts
import { harvestOutlook, openClearingAt, fieldQuality, effectiveFieldLevel,
         waterNeededFor, clearingCost, seasonAt, winterSeverity } from '../world/seasons.ts';
import { capacityOf, fullness, storedFor, leverageOver, daysToSpring,
         totalFood, villageProvision } from '../world/granary.ts';
```

**1 — put the harvest by.** The single most important new behaviour. Standing in
a granary, holding more food than a week's eating, and the fields about to shut:

```ts
if (place?.kind === 'granary' && (inv.grain ?? 0) > 7) {
  const winterComing = seasonAt(world.tick) === 'growing' && seasonProgress(world.tick) > 0.5;
  out.push({
    type: 'store', params: { good: 'grain', qty: Math.floor((inv.grain ?? 0) - 5) },
    // Foresight, not greed - and the difference is the whole point. It rises as
    // the season closes and it rises with how badly this person needs security.
    score: 0.3 + (winterComing ? 1.1 : 0.2) + mot(self, 'SECURITY') * 0.9
           + mot(self, 'KIN') * 0.5 - pressure(hunger) * 0.8,
    driver: 'motivation:SECURITY',
  });
}
```

**2 — go to the granary with sacks.** In the movement loop, beside the existing
`dest.kind === 'bakery' || dest.kind === 'granary'` hunger term:

```ts
if (dest.kind === 'granary' && (inv.grain ?? 0) > 7 && seasonAt(world.tick) === 'growing') {
  s += Math.min(1, ((inv.grain ?? 0) - 5) / 20) * (0.8 + mot(self, 'SECURITY') * 0.6);
}
```

**3 — draw on your own store when you are hungry.**

```ts
if (place?.kind === 'granary' && storedFor(world.db, place.id, self.id, 'grain') >= 1 && hunger > 0.3) {
  out.push({ type: 'withdraw', params: { good: 'grain', qty: 2 },
             score: pressure(hunger) * 1.3, driver: 'need:hunger' });
}
```

**4 — break new ground.** For the man who owns a field, has the materials and the
wages, and can see the village is short. `harvestOutlook().short > 0` is the
pressure, and it is real: it reads **48** on the seeded village.

```ts
if (place?.ownerId === self.id && place.kind === 'farm' && !openClearingAt(world.db, place.id)) {
  const cost = clearingCost(place.hectares);
  const short = clamp01(harvestOutlook(world.db).short / 200);
  if (world.stock(self.id, 'stone') >= cost.stone &&
      world.stock(self.id, 'wood') >= cost.wood &&
      self.coin >= cost.shifts * cost.wage) {
    out.push({ type: 'clear_land', params: {},
      // A hectare is a hundred sacks a year for ever, and it is HIS.
      score: 0.4 + short * 1.2 + mot(self, 'WEALTH') * 1.1 + mot(self, 'LEGACY') * 0.7
             - self.riskAversion * 0.4,
      driver: 'motivation:WEALTH' });
  }
}
```

**5 — carry the water.** Anyone standing in a field that has been ditched and
not filled — the owner most of all, because the crop is his:

```ts
const q = fieldQuality(world.db, place.id);
if (place?.kind === 'farm' && q.level > effectiveFieldLevel(q.level, place.hectares, q.waterLaid)
    && (inv.water ?? 0) >= 1) {
  out.push({ type: 'water_field', params: { qty: inv.water },
    score: (place.ownerId === self.id ? 1.0 : 0.3) + mot(self, 'WEALTH') * 0.5,
    driver: 'motivation:WEALTH' });
}
```

**6 — the bailiff builds the granary before anything else, in autumn.** The
existing `public_works` loop scores every public place the same. It should
prefer the one the village is about to need:

```ts
if (p.kind === 'granary') {
  const g = fullness(world.db, p.id, p.level);
  const short = clamp01(1 - g.capacity / Math.max(1, sacksForTheWinter(mouths)));
  s += short * 1.4 + (seasonAt(world.tick) === 'growing' ? seasonProgress(world.tick) : 0) * 0.6;
}
```

**7 — bring the harvest in.** *(Apply this one FIRST — see §0.5.)* One term in
the existing `work` candidate, beside `(onTheBooks ? 0.45 : 0)`:

```ts
+ harvestUrgency(world.tick, place.yieldPool, place.yieldCap) * 1.6 * (0.3 + keepsShare)
```

`harvestUrgency` is zero in winter, zero on ground already picked over, and
approaches one when there is a great deal still standing and very little time
left — which is what a harvest is, and why every hand in a village turns out for
one. Measured effect: the crop actually gets lifted (375 sacks in the village at
day 44 against 180 without it).

### And one thing to weigh rather than to do

`leverageOver(db, holderId, needyId, tick)` returns 0…1: how much one person
depends on another's grain, from four inputs — how empty I am, how full he is,
how deep the winter is, and what SHARE of the village's food he holds. It reads
**0 in August** (a man can glean and needs nobody) and **>0.4 in February** for a
man holding the only grain in the village.

It moves nothing on its own. It is there so that `hire`, `lend`, `seek_work`,
`threaten` and `willAcceptOffer` can all read the same number, and so a labourer
standing in front of a man with four hundred sacks knows what he is standing in
front of. Suggested first use — in `willAcceptOffer`, a hungry man in February
takes a worse wage from the man who has the grain, and both of them know why.

---

## 6. `i18n/index.ts` — text keys

| Key | English | Params |
|---|---|---|
| `ev.sown` | The fields are sown. {qty} sacks are standing. | qty |
| `ev.fieldsShut` | The frost is in. Whatever was left standing is lost — {qty} sacks of it. | qty |
| `ev.fieldRanDry` | {place} was ditched and never watered; it gave {qty} sacks less than it should have. | place, qty, water |
| `ev.stored` | {actor} put {qty} {good} by in {place}. | actor, qty, good, place, fee |
| `ev.withdrew` | {actor} drew {qty} {good} out of {place}. | actor, qty, good, place |
| `ev.withdrewParish` | {actor} opened the common store and took {qty} {good} out of it. | actor, qty, good |
| `ev.granaryFull` | {place} is full to the beams. | place |
| `ev.groundBroken` | {actor} has set men to breaking new ground at {place}. | actor, place, shifts |
| `ev.workedTheClearing` | {actor} spent the day breaking ground at {place} for {coin}. | actor, place, coin, done, need |
| `ev.groundCleared` | There is a new hectare at {place} that was not there in the spring. | place, hectares |
| `ev.workStalled` | The work at {place} has stopped. Nobody has been paid. | place, actor |
| `ev.watered` | {actor} carried {qty} of water to {place}. | actor, qty, place |
| `ev.spoiled` | {qty} {good} has gone to the damp in {place}. | qty, good, place |
| `ev.reliefGiven` | The parish gave {target} {qty} {good} out of the common store. | actor, target, qty, good |
| `ev.stoleFromTheParish` | Somebody has been at the common store. | qty, good |
| `act.store` / `act.withdraw` / `act.clear_land` / `act.water_field` | hints | — |
| `nar.amb.granaryFull` / `nar.amb.granaryBare` | ambient, by fullness | — |

Czech to match. `nar.amb.granary` already exists and currently fires on somebody
carrying grain; it should fire on what is **in** the store, which is now a real
number (`fullness`).

---

## 7. `perception.ts` — three things that should be visible

1. **What is in the granary, roughly.** `fullness(db, placeId, level)` →
   "sacks to the beams" / "half empty" / "a bare floor". Truth, not belief: it is
   nature, and anyone standing there can see it (ADR-0004).
2. **Your own store.** `holdingsOf(db, placeId, self.id)` when standing in a
   granary. This is the one number a player in February actually needs.
3. **Days to spring.** `daysToSpring(tick)` and `villageProvision(db, tick).cover`
   as a mood line, not a figure: *"There is grain enough in the village, if it
   were spread"* against *"Half the parish will not see the spring on what is
   here."* The second sentence is the whole game.

Never show `leverageOver` as a number. Show it as the sentence it is:
*"Hale Dorn has grain, and you have none."*

---

## 8. `server.ts` — the available list

The `buy` dropdown already lies (per the daily log). Do not repeat it here:
`store` should offer only what the actor holds and `STORABLE` accepts
(`grain`, `flour`, `bread`); `withdraw` should offer only what
`holdingsOf(db, placeId, self.id)` actually returns, plus the parish store when
`mayWithdraw` says the actor's office allows it. `clear_land` should appear only
where `commissionClearing` would succeed — the same four preconditions, checked
by the same functions.

---

## 9. Three supply problems this creates, stated plainly

None is mine to fix and all three will bite.

**The landowners hold everything and do nothing with it.** Measured in §0.3:
347 of 375 sacks in two pairs of hands while twenty people starve. This is the
one that decides whether any of the rest shows. The granary gives a man with
grain somewhere to put it and a man without grain nothing at all, so the store
fills with the surplus of the people who were never going to starve. Candidates,
none of them mine: **rent** (the constitution lists it as not built and it is
the obvious channel), **wages in kind** on the fields — a share of the sacks
instead of two coin — or making a landowner with three hundred sacks and a
running price actually reach for `sell`. `leverageOver` gives all three a number
to be scored against.

**Nobody sells stone.** Clearing the eighth hectare wants 12–16 stone and the
quarry is ownerless, so it has no counter (the same defect as wood in the daily
log of 2026-08-27). The patron must quarry it himself, at 2 stone a shift — six
to eight shifts before a spade touches the field. That is a real cost and it
should be a real cost, but if nobody ever clears a hectare in a 100-day run,
**this is why**, and the fix is the same one the bakery needs:
`quarry → stone seller → clearing`, arising rather than placed.

**The well is now contested.** A level-two field wants 4 buckets a hectare a
season; the seeded seven hectares at level two would want 28, and at level three
70. The well gives 3 a shift with a cap of 30. The bakery needs the same well for
the same bread. That contention is deliberate — *"everything presses on
something"* — but it means the well's `work_slots: 2` and `regen: 10` are now
load-bearing numbers, and if bread stops being baked when a field is improved,
that is the reason and it is working as designed.

---

## 10. The numbers, so nothing drifts

```
PHASES_PER_YEAR          88   = 22 days x 4 phases
winter                   44 phases = 11 days
YIELD_PER_HECTARE       100   sacks a hectare a growing season
seeded hectares            7   (4 north + 3 south)
harvestHands(4)/(3)      8/6   places to reap. The seed has 3/3 and MUST change.
annual crop              700   against 748 eaten - short by 48, on purpose
a winter for 34          374   sacks
granary at level 1       300   <- CANNOT hold a winter. That is the pressure.
granary at level 2       450   <- one public work, and the village fits
KEEPER_FEE              0.05   in kind, at the door
PARISH_TITHE           0.025   in kind, and the parish pays neither on its own
spoilage, loose         0.02   a day   -> a fifth of a hoard over a winter
spoilage, stored       0.006   a day   -> four hundredths, and less at a level
field level 2           +25%  yield,  4 buckets a hectare a season
field level 3           +50%  yield, 10 buckets a hectare a season
seasonal price factor  0.80 .. 1.25   (the canon's +/-25%, never wider)
grain: August 0.49, February 0.74, band [0.42, 1.20]
clearing the 5th ha    12 stone, 16 timber, 9 shifts, 2 coin a shift = 18 coin
field level 1->2 on 4ha 20 stone, 14 timber, 15 shifts = 30 coin, + 16 water a year
```

Every one of those is asserted in `test/seasons.test.ts`. If you change one and
do not change the others, the test names the number and the sentence it broke.
