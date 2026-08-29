# Livestock — the two verbs I could not wire

**Actor:** Claude Code · **Source:** claude · **Project:** Living Village / World
**Built:** `src/world/livestock.ts`, `test/livestock.test.ts` (9/9), the `pasture` place kind,
`meat` and `livestock` goods, two head seeded on The Common, and `livestockDay()` running in
the daily pass.

**Not built:** the two handlers, because `engine.ts` belongs to the chain worker right now.

---

## Why a beast exists at all

Not as a second field with a different name. An animal is worth having for one reason:

> Grain rots in a sack and waits to be stolen. A beast keeps itself, eats what people
> cannot, and can be killed in February exactly when it is needed.

So it is a **store**, not a crop — which is why the decision that matters is never "shall I
raise cattle" but "shall I slaughter now, or feed it through winter and eat in February".
Both answers are defensible and the wrong one kills somebody. `slaughterCase()` states the
argument; it decides nothing.

## The arithmetic, already checked

```
a game year                 88 phases, half growing, half winter
the village eats            34 x 22          =  748 day-meals a year
the fields give             7 ha x 100       =  700, one hectare short
a beast                     50 portions x 3  =  150 day-meals
```

A beast takes 29 phases and puts on flesh **only while there is grass**. The growing season
is 44 phases, so four months fits **once and never twice**. That single fact is the whole
balance, and it is a fact about the world rather than a cap somebody chose — naive maths
allowed three cycles a year and 61% of the village's food from one animal, at which point
nobody sows anything again. `test/livestock.test.ts` fails if either number drifts.

Two head seeded = 40% of a year's food. A real supplement; never the staple.

## And the loop it closes

Beasts drink, every day, whatever the season, and no cow has ever fetched its own water.

```
no water carried -> the herd fails -> no meat  -> hunger -> theft
a herd to water  -> steady paid work -> a hungry man earns -> he buys bread
```

Three head is sixty-six buckets a year that somebody must carry and wants paying for. This
is the first *standing* demand for water in the world — the bakery wants one bucket
occasionally, the herd wants one every single day.

---

## 1. `tend` — a shift with the herd

```ts
{ type: 'tend', duration: 1, params: [], visibility: 'local', weight: 0.2,
  requiresCoPresence: false, hintKey: 'act.tend', group: 'work' },
```

```ts
tend: ({ world, actor, salience, causes }) => {
  const place = world.place(actor.placeId);
  if (!place || place.kind !== 'pasture') {
    return { ok: false, code: 'no_work', reason: 'No herd here.' };
  }
  const cost = tendingCost(world.db, place.id, world.tick);
  if (cost.head === 0) return { ok: false, code: 'no_work', reason: 'Nothing to tend.' };

  // Whoever pays for the shift supplies the water: the owner if this is hired
  // work, otherwise the person doing it.
  const employment = employmentOf(world.db, actor.id);
  const store = employment && employment.placeId === place.id ? employment.employerId : actor.id;

  const water = world.stock(store, 'water');
  const fodder = world.stock(store, 'grain');
  if (water < cost.water) {
    return { ok: false, code: 'no_water', reason: `The herd wants ${cost.water} water and there is ${water}.` };
  }
  if (cost.fodder > 0 && fodder < cost.fodder) {
    return { ok: false, code: 'no_fodder', reason: 'Nothing to feed them on, and no grass.' };
  }
  world.addStock(store, 'water', -cost.water);
  if (cost.fodder > 0) world.addStock(store, 'grain', -cost.fodder);
  tended(world.db, place.id, world.tick, true);
  workedAShift(world.db, actor, world.tick);

  const params = { actor: actor.name, head: cost.head, place: place.name };
  return ok(
    world.emit({ type: 'Tended', placeId: place.id, actorId: actor.id, visibility: 'local',
      salience, textKey: 'ev.tended', textParams: params, payload: cost }, causes),
    'ev.tended', params,
  );
},
```

## 2. `slaughter` — killing it, once

```ts
{ type: 'slaughter', duration: 1, params: [T('beast')], visibility: 'public', weight: 0.5,
  requiresCoPresence: false, hintKey: 'act.slaughter', group: 'work' },
```

```ts
slaughter: ({ world, actor, intent, salience, causes }) => {
  const id = String(intent.params.beast ?? '');
  const beast = herdAt(world.db, actor.placeId).find((b) => b.id === id);
  if (!beast) return { ok: false, code: 'no_target', reason: 'No such beast here.' };
  if (beast.ownerId !== actor.id) {
    // Killing somebody else's animal is not slaughter, it is theft of the most
    // valuable thing they own. Route it through `steal` rather than allowing it.
    return { ok: false, code: 'not_yours', reason: 'That beast is not yours.' };
  }
  const portions = slaughterBeast(world.db, beast.id, world.tick);
  if (portions <= 0) return { ok: false, code: 'nothing', reason: 'There is nothing on it.' };
  world.addStock(actor.id, 'meat', portions);

  const params = { actor: actor.name, portions };
  return ok(
    world.emit({ type: 'Slaughtered', placeId: actor.placeId, actorId: actor.id,
      visibility: 'public', salience: Math.max(salience, 0.7),
      textKey: 'ev.slaughtered', textParams: params, payload: { portions } }, causes),
    'ev.slaughtered', params,
  );
},
```

Import from `../world/livestock.ts`: `herdAt`, `tendingCost`, `tended`,
`slaughter as slaughterBeast`, `slaughterCase`, `portionsFrom`, `isReady`.

## 3. `native.ts` — three reasons to act

**Tending** should be scored like any other paid shift, with one difference: a beast that
has not been tended for a while is *urgent* in a way a field never is.

```ts
// A field forgotten for a week is a field. A herd forgotten for a week is dead
// capital, and the owner of it should feel that before anybody else does.
const neglect = world.tick - Math.min(...herdAt(world.db, place.id).map((b) => b.lastTendedTick));
score = 0.3 + (owner ? neglect * 0.08 : 0) + wageOffered * 0.2;
```

**Slaughtering** — use `slaughterCase(db, beast, tick, ownerFoodDays)`, which returns
`advise: 'wait' | 'kill'` and a reason key. Do not re-derive the argument; it is stated once
so a native, a player and an external mind all meet the same one.

**Buying a beast** — `REFERENCE_PRICE.livestock` is 90, about a tenth of every coin in the
village. That is deliberate: livestock was the peasant's capital, and buying one should be
the largest decision most inhabitants ever make.

## 4. Strings

```
ev.tended       {actor} waters the {head} head at {place}.
ev.slaughtered  {actor} slaughters a beast: {portions} portions of meat.
act.tend        Water and feed the herd.
act.slaughter   Kill a beast for meat.
livestock.failing / .hungryNow / .stillGrowing / .keepForWinter / .ready
```

## What is deliberately not built

- **Breeding.** Beasts are bought and seeded, never born. Adding it means a second growth
  curve and a reason for two animals to be in the same place, and neither earns its keep yet.
- **Milk, hide, draught.** Each is a good with a purpose and belongs in the content model
  (`docs/content-model-design.md`), not in another hardcoded table.
- **Disease.** Neglect kills; nothing else does. A murrain that takes a whole herd in a week
  is a wonderful story and a terrible thing to add before the ordinary case works.
