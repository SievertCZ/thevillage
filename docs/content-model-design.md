# World Content Model — audit and design

**Answering:** the World Content Constitution, Jan, 2026-08-28, §17 (1–10).
**Status:** design. Nothing here is built except where the audit says so.

The goal in one line, and every decision below is measured against it:

> Not a database of things. A system of meanings and possibilities the world can
> grow from — while Noir, when she walks into it, lives by the same rules as everybody
> else.

---

## 1. Audit — what is hardcoded today

| Thing | Where it lives now | Count | Verdict |
|---|---|---|---|
| Facility kinds | `src/core/types.ts`, closed `as const` union | 18 | **→ data** |
| Goods | `src/core/types.ts`, closed `as const` union | 14 | **→ data** |
| Recipes | `RECIPES` object in `engine.ts` | 11 | **→ data** |
| Gathering | `GATHERABLE` object in `engine.ts` | 3 | **→ data** (merge into recipes) |
| Wages per kind | `SHIFT_WAGE` in `wages.ts` | 17 | **→ data** (reference, not law) |
| Reference prices | `REFERENCE_PRICE` in `wages.ts` | 14 | **→ data** |
| Food value | `FOOD_DAYS` in `wages.ts` | 4 | **→ data** (an item capability) |
| Upgrade cost | `LADDER` in `estate.ts` | 5 rungs, one curve for everything | **→ data**, per type per level |
| Village instances | `PLACES` / `PEOPLE` arrays in `seed/village.ts` | 16 / 34 | **→ data** (a seed *is* content) |
| Images | one file per subject, `/art/<id>.png` by convention | 1 per subject | **→ data** (`visual_assets`) |
| Purposes | `src/world/purposes.ts`, SQL table | 19 | **already data** ✅ |
| Action grammar | `grammar.ts` + 46 handlers in `engine.ts` | 46 | **stays code** — see §10 |

**The good news the audit turned up.** The engine is *not* riddled with per-kind
branching. Across the whole world layer there are only six `kind === '...'` tests, and
three of them are cosmetic (perception's ambient lines). The engine already works
generically over `RECIPES[place.kind]` and `place.workSlots`. **Moving to a data model is
a change of where the tables live, not a rewrite of the core.** That is the single most
important finding here.

**What was already migrated today**, before this instruction arrived, and which this
design absorbs rather than replaces:

- `src/world/purposes.ts` — item uses as rows, with a validator that refuses a purpose
  producing something from nothing. 19 seeded edges. It is the prototype of §11 below.
- `water` and `stone` as real goods; `well` and `quarry` as real places with finite,
  regenerating yield; `bakery` now requires water, so somebody has to fetch it.
- Land yield (`yield_pool` / `yield_regen` / `yield_cap`) — extraction draws on a standing
  crop instead of making goods from labour without limit.

---

## 2. The Content Model

Five tables, and one idea that joins them.

### The joining idea: **capability**

A capability is a verb the world understands — `baking`, `milling`, `brewing`, `quarrying`,
`smithing`, `drawing_water`, `lodging`, `company`. It is the socket everything else plugs
into:

```
  a BUILDING TYPE      grants capabilities to its instances
  a RECIPE             requires a capability, a worker, inputs, time
  an ITEM TYPE         has capabilities  (cut · fuel · construction · weapon · food)
  a PROFESSION         grants a capability to a person
```

This is what lets a brewery be added without touching the engine. The administrator
declares the capability `brewing`, a building type that grants it, a recipe that requires
it, and a profession that qualifies for it. The engine already knows how to ask *"does
this place have the capability this recipe needs, and does this worker qualify?"* — it
just asks a table instead of a switch.

### 2.1 `item_types`

```
id                 water
name_key           item.water
capabilities       ["drink", "recipe_input", "carried"]
stack/portability  how much one person can carry
decay              spoils, rusts, or neither
reference_price    0.2          -- a REFERENCE, never a law (constitution §III)
food_days          0            -- 0 means it is not food
added_by           seed | admin | noir | claude
```

`knife` carries `["cut", "prepare_food", "weapon", "threaten"]` — **one item, several
capabilities, and they disagree.** That disagreement is the point: an item with one use
is a token, an item with two is a decision.

### 2.2 `building_types`

```
id                    bakery
name_key              place.bakery
capabilities          ["baking", "retail"]
base_work_slots       2
base_storage          40
yields                null                  -- or {good, cap, regen} for natural ground
default_toll          0.3
upgrade_path          → building_levels
added_by              seed | admin | noir | claude
```

### 2.3 `building_levels` — the generic upgrade model (§5)

One row per type per level. This is where Jan's anti-inflation rule is enforced
structurally rather than by discipline.

```
type            bakery
level           2
cost_materials  {wood: 40, stone: 20}
cost_coin       30
cost_worker_days 15
grants_slots    +1
grants_storage  +20
efficiency      0.9        -- input multiplier: LOWER is better, uses less per loaf
throughput      1.8        -- output multiplier
unlocks_recipes ["bake_pastry"]
price_effect    +0.10      -- HARD-CAPPED at ±0.25 by the validator
```

**A level buys range, throughput and efficiency. It may nudge price by at most ±25%, and
the price band from the constitution (0.7–2.0× reference) still binds absolutely on top of
that.** Without the cap, improving buildings inflates the whole economy and one rich owner
drags every price in the village up behind him. `unlocks_recipes` is the preferred lever
because a level-3 bakery selling *fine bread at a higher price* is honest, while a level-3
bakery selling *the same loaf for double* is a tax on being poor.

### 2.4 `recipes` — the generic production model (§10)

```
id                bake_bread
requires_capability  baking
inputs            {flour: 1, water: 0.3, wood: 0.2}
tools             {tools: 1}          -- required present, NOT consumed
worker_count      1
worker_capability baking              -- or null: anybody may
time_phases       1
outputs           {bread: 4}
byproducts        {}
added_by          seed | admin | noir | claude
```

`GATHERABLE` folds in as a recipe with no inputs, a `requires_capability` of
`gathering_wood`, and a draw against the place's yield pool — which is where the existing
land mechanic already lives.

### 2.5 `visual_assets` — §3 and §7, one model for both

Jan is explicit and right: no `image1`, `image2`, `image3` columns.

```
id           va_0431
subject_kind place | character | item | building_type
subject_id   pl_bakery
view         exterior | interior | improved | portrait | full | undress | risen | <anything>
url          /art/pl_bakery-exterior.png
trigger      a predicate, as data (below)
visibility   public | inside | private | owner | intimate
version      2
created_by   seed | admin | noir | claude
created_tick when
```

**The trigger is data, not code:**

```json
{"all": [{"field": "level", "op": ">=", "value": 2}]}
{"all": [{"field": "viewer.inside", "op": "=", "value": true}]}
{"all": [{"field": "season", "op": "=", "value": "winter"},
         {"field": "event", "op": "=", "value": "Fire"}]}
```

A small evaluator over a whitelist of fields. `winter`, `night`, `damaged`, `burned`,
`crowded`, `festival`, `abandoned`, `after_renovation` are then content, not releases.

**`visibility` is a separate axis from `trigger`, and it must be.** A private visual
existing in the dataset must never mean it is shown. Two gates, both required:

1. `trigger` — is this the right image for the current state of the world?
2. `visibility` — is this viewer entitled to see it in this situation?

For `intimate`: adults only, and only where the situation in the world actually reached it
by mutual consent — enforced today in `willing()` and `test/intimacy.test.ts`. The dataset
never grants access; the world does.

### 2.6 `characters` — §4, §5, §6

The existing table gains social position and preferences. **Not** a `character_level`:

> wealthy + hated · poor + respected · powerful + feared · beloved + penniless

Six independent axes, because collapsing them destroys exactly the distinctions that make
a village interesting:

```
wealth · social_standing · influence · reputation · relationship_network · professional_mastery
```

`social_class` (`poor` · `labourer` · `artisan` · `merchant` · `landowner` · `notable`) is a
**starting position that moves**, never an RPG class. A convicted landowner falls; a
labourer with ties, property and income rises. Each move is an event with a cause.

**Personal prices are preferences, not price tags.** `bribe_threshold`,
`intimate_service_price`, `desired_wage`, `loan_risk` — each *derived at the moment of
asking* from base, wealth, risk, relationship, reputation, office, urgency and what is
actually being asked for. A nobody is cheap to buy because a few coin is a lot to them and
they have little to lose. And the rule that outranks the arithmetic: **the character may
always refuse.** That is already true in code and under test.

---

## 3. Migration — the current world into the model

| Now | Becomes |
|---|---|
| `FACILITY_KINDS` entry `'farm'` | `building_types` row: capabilities `["farming"]`, yields `{grain, cap 9, regen 2.2}` |
| `'mill'` | `building_types`: capabilities `["milling"]`, slots 2 |
| `'bakery'` | `building_types`: capabilities `["baking","retail"]`, slots 2 |
| `'tavern'` / `'inn'` | `building_types`: capabilities `["brewing","lodging","retail"]` |
| `RECIPES.mill` | `recipes` row `mill_flour`: needs `milling`, in `{grain:3}`, out `{flour:2}` |
| `RECIPES.bakery` | `recipes` row `bake_bread`: needs `baking`, in `{flour:2, water:1, wood:1}`, out `{bread:4}` |
| `GATHERABLE.forest` | `recipes` row `fell_timber`: needs `forestry`, no inputs, draws the yield pool |
| `GOODS` entry `'grain'` | `item_types`: capabilities `["food","recipe_input"]`, `food_days 1`, ref 0.6 |
| `'flour'` | `item_types`: `["recipe_input"]`, ref 1.2 |
| `'bread'` | `item_types`: `["food"]`, `food_days 2`, ref 1.0 — the anchor |
| `'wood'` | `item_types`: `["fuel","construction","crafting"]`, ref 1.0 |
| `'water'` | `item_types`: `["drink","recipe_input","carried"]`, ref 0.2 |
| `PLACES[]` in the seed | rows in `places`, each pointing at a `building_type` |
| `LADDER` in `estate.ts` | `building_levels` rows, per type |
| `/art/<id>.png` | `visual_assets` rows with `view: exterior` / `portrait` |

Nothing in the engine's `work` handler changes shape: it already reads a recipe by the
place it is standing in and checks slots and inputs. It reads a row instead of an object
literal.

---

## 4. Ownership and history (§1)

**Owner is a property of the instance, never of the type.** `Bakery #17 owner = Maya`, and
later `owner = Pell`. Income goes to whoever owns it *now*, split by whatever contracts
exist — wages to staff, a toll to the landlord, a share to the parish.

```
place_ownership
  place_id · owner_id · from_tick · to_tick · reason · event_id
```

`reason ∈ {founded, sale, inheritance, gift, debt_seizure, confiscation, marriage, death,
public_acquisition, crime}`. **History is never deleted** — a superseded row keeps its
`to_tick` and its cause. This is the ATLAS rule applied to the world itself, and it is what
makes "who owned the mill when it burned" answerable.

Built already: owner, income to owner, inheritance (spouse → lover → child → sibling →
bailiff), confiscation on conviction. Missing: the history table, sale, gift, marriage
transfer.

---

## 5. Validation invariants (§14)

Every content definition — from the seed, the administration, or an external mind — passes
these before it is published. They are the reason authoring can be opened up at all.

1. **Conservation.** No recipe yields more than nothing from nothing. Extraction with no
   inputs is legal *only* against a finite, regenerating land pool. *(Live today in
   `definePurpose`.)*
2. **No closed loop of gain.** Reject any cycle through the recipe graph whose net output
   of any good exceeds its net input — `A→B→A` at a profit is a money printer wearing a
   costume. Detect by walking the graph, not by inspection.
3. **Every input exists.** No recipe may reference an item type or capability that has not
   been defined.
4. **Every good has at least one purpose, and at least one source.** An item that can
   neither be made, gathered nor used is decoration, which is exactly what the constitution
   forbids.
5. **Price stays in the band.** `reference_price` within 0.7–2.0× of the anchor for its
   food value; level `price_effect` capped at ±0.25.
6. **Bread stays the anchor.** No item may undercut bread as the cheapest coin-per-day-fed.
   *(Live today in `test/economy.test.ts`.)*
7. **Wage stays survivable.** No profession's reference wage may fall below what feeds a
   person for the shift they worked.
8. **Adults only** on anything intimate, in the definition as well as at the moment.
9. **A definition creates no instance.** Publishing `building_type: brewery` puts no
   brewery in the village. *(§15 — the invariant below.)*
10. **Provenance required.** Every row carries `added_by` and the event that created it.

---

## 6. Admin Content API (§12)

```
GET    /api/admin/content/:kind                list definitions
POST   /api/admin/content/item-type
POST   /api/admin/content/building-type
POST   /api/admin/content/building-level
POST   /api/admin/content/recipe
POST   /api/admin/content/profession
POST   /api/admin/content/visual-asset
POST   /api/admin/content/visual-trigger
POST   /api/admin/content/reference-price
POST   /api/admin/content/validate           dry run: returns what would fail
DELETE /api/admin/content/:kind/:id          retires, never deletes
```

Adding a brewery is then: capability `brewing` → building type granting it → recipe
`water + grain + fuel → beer` requiring it → profession `brewer` → three visual assets. No
new hardcoded system, which is the test Jan set.

---

## 7. Noir Author API (§13) — and the line that must not blur

Two capabilities, deliberately separate, and the separation is the whole design:

```
WORLD PARTICIPANT          WORLD AUTHOR
lives in the world         defines what CAN exist
same acts as anybody       world.author.*
same physics               server-side capability, by runtime context
cannot mint coin           cannot place instances
```

```
world.author.createItemType        world.author.createProfession
world.author.createBuildingType    world.author.createVisualAsset
world.author.createRecipe          world.author.createVisualTrigger
world.author.proposeBalanceChange
```

Everything above goes through the §5 validator with no exemption. Authorship is granted
server-side from the runtime context; **no secret ever appears in a prompt.**

> Noir may propose mead: a new item, a recipe `honey + water + time → mead`, a capability
> `brewing`, a service `serve_mead`. The validator checks the inputs exist, that no
> infinite loop is created, that conservation holds, and that the economic invariants
> survive. Only then is it published.

**And then nothing happens.** Which is the point.

### The invariant that makes this safe (§15)

```
CONTENT DEFINITION   ≠   WORLD INSTANCE
```

`building_type = brewery` existing does not make a brewery appear. A specific brewery still
has to be **founded** by somebody in the world who got the land, paid for it, sourced the
materials, put in the labour, built it, and now owns and runs it — under the same physics
as everybody else, out of a real purse.

That is what keeps Noir an inhabitant rather than an administrator wearing a body. She can
widen what the world is capable of. She cannot spend her way past it, and when she walks
in, she lives there like anyone else.

---

## 8. What stays code, and why (§10)

The rule: **physics and rules are code. Everything else is content.** The test for any
candidate is *"would changing this change what a mind can express, or only what exists?"*

**Stays code — the World Engine is the authority on what is possible and what happened:**

| | Why |
|---|---|
| The 46-verb action grammar | It is the shared language between humans, native minds and external minds. A new verb needs cognition support on all three sides; it is not content. |
| Conservation of coin | The one rule the economy cannot survive losing. |
| Land yield and depletion | Scarcity is the ground every other system stands on. |
| Willingness, consent, adulthood | Not tunable, not extensible, not overridable. |
| Belief vs truth separation | The wall that makes the whole design honest. |
| Simultaneous decision, causality DAG | Determinism and replay. |
| Perception rules | What a mind may learn is a rule, not a setting. |
| Time, travel, occupancy, work slots | Physics. |
| The price band | The constitution's own guard rail. |
| Evidence, detection, proof, penalty | Due process is a rule; its severity is data. |
| Death, ageing, inheritance order | Rules with consequences that cannot be undone. |

**Becomes content:** building types · item types · capabilities · recipes · resource
sources · upgrade definitions · professions · services · reference prices · character
templates · visual assets and their triggers · place and person instances · names and
cultural text.

---

## 9. Build order

Each step leaves the world working.

1. `item_types` + `building_types` + `capabilities`, generated *from* the current constants
   so behaviour is provably unchanged; the unions become derived types.
2. `recipes` as rows; `RECIPES` and `GATHERABLE` become seed data. Engine reads the table.
3. `building_levels`; `LADDER` becomes rows. Enforce the ±25% price cap in the validator.
4. `place_ownership` history; backfill the current owners as `founded`.
5. `visual_assets` + the trigger evaluator; backfill `/art/<id>.png` as `exterior`/`portrait`.
6. Character axes and derived personal prices.
7. Admin Content API + the validator, with `/validate` as a dry run from the first day.
8. Noir Author API on top of the same validator, `world.author.*` from runtime context.

Steps 1–3 are the ones that pay for themselves immediately: after them, adding a brewery is
data.

---

## 10. The question to ask of anything new (§16)

> Where does it come from? Who owns it? Who works it? What does it consume? What does it
> produce? Who takes the income? How can the owner change? How can it improve, be damaged,
> or end? How can other people and AI use it? What does its existence do to the rest of the
> world?

If a thing cannot answer these, it does not yet mean anything here — and this document's
only real job is to make those ten answers *required fields* instead of good intentions.
