# Audit — what is built and never called

**Actor:** Claude Code (`actor_type: claude`) · **Source:** claude · **Project:** Living Village / World
**Date:** 2026-08-28 · **Method:** static cross-reference of every `export function` / `export const`
in `src/` against every reference in `src/`, `test/`, `scripts/`, `public/`; every `CREATE TABLE`
against every `INSERT` / `UPDATE` / `SELECT`; `ACTIONS` against `HANDLERS` in both directions;
every text key against both merged dictionaries in both directions; plus a live 120-day run.

**Nothing under `src/`, `test/` or `public/` was changed.** Scratch artefacts only.

## The run this report measures

```
node --no-warnings src/run.ts --fresh --days 120 --quiet --db <scratch>/audit.sqlite
seed 20260827, tick 480, day 121
3875 acts, 643 refused (86% accepted)
1 of 34 alive at the end
```

Every "zero rows" and "never fires" below is from that database unless stated otherwise.

---

## Summary table

| # | What | Cost |
|---|---|---|
| 1 | `src/world/seat.ts` — whole module, imported by nothing in `src/` | 273 lines, 2 tables that never exist |
| 2 | Four granary verbs still absent | granary + parish relief + clearings are 0 rows at day 121 |
| 3 | `resolveImage` never called by the server | 155 of 220 rendered pictures unreachable |
| 4 | `src/world/retreat.ts` — one live entry point, permanently false | 366 lines, table never created |
| 5 | 11 verbs with handlers appear in no affordance list | ladder, herd, office and keep verbs unreachable |
| 6 | Voice: three of five kinds generated and thrown away | model calls paid for, output discarded |
| 7 | 622 defective event renderings in 120 days, both locales | players read `ev.tended` and `{days}` |
| 8 | `impressionKey`'s rung argument never passed | 4 correct phrases in 2 languages, unreachable |
| 9 | `seasonalPriceTarget` never called | grain in February costs what it costs in August |
| 10 | Content model: `building_levels` + `item_types` written, never read | 116 rows, ladder still hardcoded |
| 11 | `purposes` — 19 rows written, never read, note keys missing | whole module orphan |
| 12 | `UI_EXTRA_KEYS` never reaches `uiStrings()` | ~110 strings merged into the dict, never sent |
| 13 | Four tables in `db.ts` with no writer and no reader | `chronicle` `claims` `goals` `houses` |
| 14 | `actionCatalogue()` declares `duration` and never sets it | `/api/grammar` ships `undefined` |
| 15 | `stalledClearings` no caller | abandoned work is never announced |
| 16 | `missingKeys()` no caller | "used by a test" — it is not |
| 17 | Assorted dead helpers | listed at the end |

---

## 1. `src/world/seat.ts` is imported by nothing in `src/`

**What it is.** 273 lines, 14 exports, two tables (`seats`, `inflows`), a 70-line header
arguing the constitutional case for an endowment that does not break the first law, and
`test/seat.test.ts` proving it. `src/world/seat.ts:76` — `ENDOWMENT = 10000`.

**The evidence.**

```
$ grep -rn "world/seat.ts" src/
(nothing)
```

Not one file under `src/` imports it. Every one of its exports is reachable only from
`test/seat.test.ts`:

```
src/world/seat.ts:132  endow           test=7 scripts=0   no src caller, no self-call
src/world/seat.ts:200  takeSeat        test=4
src/world/seat.ts:155  inflowsOf       test=2
src/world/seat.ts:233  weeklyUpkeep    test=2
src/world/seat.ts:262  whatItBuys      test=2
src/world/seat.ts:76   ENDOWMENT       test=10
```

And the tables never come into existence, because `ensureSeatTables` (`seat.ts:87`) is
only ever called from inside the module's own functions:

```
120-day run:  seats    TABLE DOES NOT EXIST
              inflows  TABLE DOES NOT EXIST
```

**What the world does instead.** There is no seat, no endowment, no declared inflow and no
retainer. `test/economy.test.ts:68` even carries its own private reimplementation of
`declaredInflows()` rather than importing `declaredInflow` from the module that owns it —
so the conservation proof the header describes is being computed twice, once in a module
nothing runs and once in a test that does not know that module exists.

**Smallest change that connects it.** `seedVillage` needs one call to `ensureSeatTables(db)`
plus `endow(...)` for the seated character, and `tick.ts` needs `weeklyUpkeep` on the same
weekly cadence as `WEEKLY_DUES`. Until a seat is actually taken, `takeSeat` / `retainersOf` /
`whatItBuys` have nothing to answer about.

---

## 2. The four granary verbs are still absent everywhere

`docs/seasons-api-requests.md` §3–§8 asked for `store`, `withdraw`, `clear_land` and
`water_field`. **None of the four exists in any layer.**

```
$ grep -rn "'store'\|'withdraw'\|'clear_land'\|'water_field'" src/ public/
src/world/granary.ts:461:  kind: args.kind ?? (leave.standing === 'office' ? 'relief' : 'withdraw'),
```

That single hit is an internal ledger label, not a verb. Confirmed in both directions:
`ACTIONS` in `src/world/grammar.ts` holds 52 verbs, `HANDLERS` in `src/world/engine.ts:1381`
holds 53 keys, and the four are in neither. There is no `act.store` / `act.withdraw` /
`act.clear_land` / `act.water_field` in either locale, no `native.ts` candidate, and neither
`granary.ts` nor `seasons.ts` is imported by `perception.ts` or `server.ts` at all.

**What the world does instead.** At day 121, with 33 of 34 dead:

```
granary_stores    0 rows
granary_ledger    0 rows
clearings         0 rows
Spoiled events    0
ReliefGiven events 0
```

The consequences chain:

- `deposit` (`granary.ts:334`) is the only writer of `granary_stores`, and it is called
  only from `test/`. So the store is empty for the entire life of every world.
- `parishFeedsTheHungry` (`tick.ts:791`) **is** wired and runs every winter dawn — and
  `distributeParishRelief` reads `granary_stores`, which is empty, so it distributes
  nothing, every day, for ever. A system that runs correctly and can only ever return zero.
- `PARISH_TITHE` and `KEEPER_FEE` are collected on deposit, so the parish has no income in
  kind at all.
- `spoilStored` (`tick.ts:765`, inside `spoilEverything` at `tick.ts:760`) iterates granaries that hold nothing; only the loose half
  of the spoilage arithmetic has any effect, which inverts the intended incentive — storing
  is strictly impossible, hoarding at home is the only option.
- `commissionClearing` (`seasons.ts:694`) and `workAClearingShift` (`seasons.ts:794`) are
  test-only. `clearingCost`, `fieldLevelCost`, `openClearingAt`, `closeClearing`,
  `openClearings`, `clearingById` therefore never run in a world. The seeded seven hectares
  are the only ground there will ever be.
- `layWater` (`seasons.ts:392`) is test-only, so `field_quality.water_laid` is never
  incremented, so `effectiveFieldLevel` can never exceed level 1, so `FIELD_LEVELS`,
  `waterNeededFor` and the whole irrigation model are inert.

**There is a second, subtler split-brain here.** `bequeath` (`survival.ts:169`) was fixed
today and now sends an heirless estate to `inventory` under `owner_id = 'parish'` — verified,
0 food in corpses at day 121. But `distributeParishRelief` reads `granary_stores` with
`owner_id = 'parish'`, which is a **different store**. At day 121 the run held:

```
inventory      parish grain 65.8, water 253.7, wood 146.5, ale 43.6, iron 12, meat 2
granary_stores parish        (no rows at all)
```

65 sacks the parish owns and cannot give out, because the only verb that reads that heap is
`dispose_estate` — which, per finding 5, nobody can reach.

**Smallest change that connects it.** §3 and §4 of `docs/seasons-api-requests.md` are
written out as literal code. Adding the four grammar entries and the four handlers is the
whole of it; the modules underneath are finished and tested.

---

## 3. `resolveImage` is never called by the server — 155 of 220 pictures are unreachable

**What it is.** `src/visual/dataset.ts:525`, the function that answers "the right picture of
this thing, in this situation". `docs/visual-api-requests.md` §2 asked for it.

**The evidence.**

```
$ grep -n "resolveImage\|buildContext" src/adapter/server.ts
(nothing)
```

Every image call site in `server.ts` — lines 610, 652, 655, 678, 913, 923, 932, 1027, 1033,
1145, 1232, 1283 — uses `artUrl(id)`, which is `existsSync('data/art/<id>.jpg')`
(`src/visual/render.ts:77-83`). It can only ever return the bare-named file.

```
$ ls data/art | wc -l                 220
$ ls data/art | grep -v "__" | wc -l   65      <- everything artUrl can reach

images table in data/world.sqlite (196 rows):
  38 portrait   32 full   32 risen   32 undress
  17 exterior   17 icon   14 interior   14 improved
```

**What the world does instead.** 155 files that were rendered — at 12–18 s each on an RTX
5090 — sit on disk and in the table and can never appear on a page. `interior`, `improved`,
`full` and `risen` are exactly the slots whose entire purpose is to differ by situation, and
none of them can be selected because nothing ever evaluates a `showWhen`. `gateOpen`,
`evaluateShowWhen`, `FALLBACK_CHAIN`, `proceduralUrl` and `imagesInSlot` all have no caller
in `src/`. `buildContext` (`visual/context.ts:110`) is reachable only from `scripts/`.

Note the bridge is doing real work and hiding the problem: the generator copies a
character's `portrait` bytes over `<id>.jpg`, so pages look right and the drift fix is
visible — which is exactly why nobody has noticed the other seven slots are dark.

**Smallest change that connects it.** The two imports and four call sites written out in
`docs/visual-api-requests.md` §2. `resolveImage` falls back to `/api/portrait/<id>.svg`, so
wiring it cannot make any page worse.

---

## 4. `src/world/retreat.ts` — 366 lines with one live entry point, and it is permanently false

**The evidence.** `perception.ts:29` imports exactly one symbol:

```
$ grep -rn "from '.*retreat.ts'" src/
src/world/perception.ts:29:import { isUnwitnessed } from './retreat.ts';
```

And nothing anywhere — `src/`, `test/`, `scripts/`, `public/` — references the module's
other entry points:

```
$ grep -rn "\bfound\b\|\bweather\b\|theMirror\|theVantage\|admit\|turnOut\|mayEnter\|retreatOf" src/ test/ scripts/ public/ | grep -v retreat.ts
(no hit that is a call — only the word "weather" inside unrelated comments and
 'ev.flirted' / 'mem.flirtedWithMe' strings, and `found` as a local variable in
 server.ts:406 and the string 'not found')
```

`isUnwitnessed` (`retreat.ts:215`) is `retreatAt(db, placeId) !== null`, and the only writer
of `retreats` is `found` (`retreat.ts:251`), which has no caller. So:

```
120-day run:  retreats  TABLE DOES NOT EXIST
```

**What the world does instead.** `isUnwitnessed` returns `false` for every place, on every
call, for ever. The one rule the module contributes to the running world is a constant.
`THE_READING`, `RETREAT_COST`, `UPKEEP_PER_YEAR`, `weather()` (the upkeep decay),
`theMirror()` and `theVantage()` never execute.

**Smallest change that connects it.** The grammar already has `found` with a `kind`
parameter (`grammar.ts:177`). Routing `kind === 'retreat'` in the `found` handler to
`retreat.found(...)`, and calling `weather(db, tick, PHASES_PER_YEAR)` once a year in
`tick.ts`, is the minimum that makes the module part of the world.

---

## 5. Eleven verbs have handlers and appear in no affordance list

`availableActions` (`src/world/perception.ts:403`) is the only thing that fills
`observe.available`, and the client (`public/index.html`) shows only what is in it. Compared
against the 52 verbs in `ACTIONS` and the 32 verbs `native.ts` can propose:

| verb | handler | in `availableActions`? | native proposes it? | reachable by |
|---|---|---|---|---|
| `flirt` | yes | **no** | yes (via `nextRung`) | natives only |
| `kiss` | yes | **no** | yes (via `nextRung`) | natives only |
| `lie_with` | yes | **no** | yes (via `nextRung`) | natives only |
| `tend` | yes | **no** | yes | natives only |
| `slaughter` | yes | **no** | yes | natives only |
| `proposition` | yes | **no** | yes | natives only |
| `respond` | yes | **no** | no | **nobody** (client offers it unilaterally) |
| `requisition` | yes | **no** | no | **nobody** |
| `dispose_estate` | yes | **no** | no | **nobody** |
| `provide` | yes | **no** | no | **nobody** |
| `settle_keep` | yes | **no** | no | **nobody** |

**The evidence.** `perception.ts:411-517` is a flat list of `add('...')` calls; none of the
eleven appears in it. `native.ts` proposes 32 verb literals (`grep -o "type: '[a-z_]*'"`)
plus whatever `nextRung` returns at `native.ts:1202`. `public/index.html:644-673` names
`respond` in its own tables and offers it unconditionally on `doneToYou` — a client asserting
a precondition it inferred from `grammar.ts`.

**What the world does instead.**

- **The intimate ladder is closed to players.** `availableActions` offers `court`
  (`perception.ts:461`) and never `flirt`. `RUNG_RULES.court.after` requires `flirt`, so a
  player's only visible romantic verb is one the ladder will always refuse. This is
  measurable in the run's refusal ledger, which is the same defect reaching natives whose
  scoring skipped a rung:

  ```
  111x  bond.block.skipped
   48x  bond.block.notEarned
   29x  bond.block.tooFast
  ```

  And the ladder tops out where the affordances do — 6 `Flirted`, 11 `Courted`,
  **0 `Kissed`, 0 `Intimacy`, 0 `Conceived`, 0 births, `pregnancies` 0 rows in 120 days.**
  `checkProgression`'s `BOND_REQUIRES_RUNG` needs `kiss` for `spouse`, so no marriage can
  form either — 4 `Bond:companion` events and nothing above it.
- **The herd is invisible.** A player can never `tend` or `slaughter`, so the whole
  livestock module is native-only. 5 `Tended`, 1 `Slaughtered` in 120 days.
- **`dispose_estate` is the only verb that can move the parish heap** (`engine.ts:3125`
  reads `inventory WHERE owner_id = 'parish'`), and nothing can invoke it. 65 sacks sat
  there while the village died down to one person.
- **`provide` and `settle_keep`** are the two verbs the child-support system exists for.
  `child_support` has 0 rows; it could not have any.

**Smallest change that connects it.** Eleven `add(...)` lines in `availableActions`, gated
the way the neighbouring lines already are — `add('tend')` when the place is a pasture with
a herd, `add('flirt')` from `nextRung(...).offered`, `add('respond')` when someone is
present, and the four office/keep verbs on `self.office !== 'none'` and on
`openSupportsOf(...)` respectively.

---

## 6. Voice: three of five kinds are generated every phase and thrown away

**What it is.** `warmVoices` (`voice.ts:1150`) is wired at `server.ts:111` and runs after
every committed tick. It spends its act budget calling `voiceForEvent` and files each line
under `voiceKeyForEvent(ev, locale)` (`voice.ts:1040`), which resolves to `actVoiceKey`,
`rumourVoiceKey` or `bargainVoiceKey`.

**The evidence.** `server.ts` imports seven voice symbols (`server.ts:51-59`):
`feltVoiceKey`, `placeFacts`, `placeVoiceKey`, `voiceFelt`, `voiceLine`, `voicePlace`,
`warmVoices`. It does not import `actVoiceKey`, `voiceKeyForEvent`, `voiceAct`, `voiceNow`
or `voiceStats`. Those five have **zero references anywhere** outside `voice.ts`:

```
src/agent/voice.ts:233   actVoiceKey        no reference outside own file
src/agent/voice.ts:248   voiceAct           no reference outside own file
src/agent/voice.ts:760   voiceRumour        no reference outside own file
src/agent/voice.ts:950   voiceBargain       no reference outside own file
src/agent/voice.ts:1040  voiceKeyForEvent   no reference outside own file
src/agent/voice.ts:1214  voiceNow           NO CALLER ANYWHERE
src/agent/voice.ts:1230  voiceStats         NO CALLER ANYWHERE
```

`eventsText` at `server.ts:686` — where `docs/voice-api-requests.md` §2c asked for `said` —
carries `rendered` and nothing else.

**What the world does instead.** Up to four model calls per phase produce act, rumour and
bargain lines that are stored in memory and never looked up by anything. `ambient` (§2a) and
`felt` (§2b) landed and work. §2c, §3a (`voiceNow` on the reactive counter-act) and §4
(`voiceStats` on `/api/visual`) did not.

There is also a locale bug in the half that landed: `server.ts:111` warms under a hardcoded
`'en'`, while `server.ts:556` looks up under the player's `locale`. A Czech player's cache
never hits on first look.

**Smallest change that connects it.** One line at `server.ts:686`:

```ts
said: voiceLine(voiceKeyForEvent(e, locale) ?? '')?.text || null,
```

plus `locale` instead of `'en'` at line 111.

---

## 7. 622 defective event renderings in 120 days, in both locales

Rendering every distinct `(text_key, text_params)` pair in the run through a mirror of
`server.ts:295 render()`:

```
  136x [en/cs] WagesPaid/ev.wagesInKind      WHOLE KEY      "ev.wagesInKind"
  106x [en]    WagesMissed/ev.wagesMissed    unfilled {days}
               "Dren Coll cannot pay Alma Pike. That is {days} day(s) owed."
  106x [cs]    WagesMissed/ev.wagesMissed    unfilled {days}
               "Dren Coll nemá čím zaplatit Alma Pike. Dluží už {days} dní mzdy."
   48x [en/cs] Ate/ev.ate                    raw good.meat
               "Dren Coll eats (good.meat), +3 days."
   15x [en/cs] Gifted/ev.gaveGift            raw good.meat
               "Hale Dorn offers Dren Coll good.meat."
    5x [en/cs] Tended/ev.tended              WHOLE KEY      "ev.tended"
    1x [en/cs] Slaughtered/ev.slaughtered    WHOLE KEY      "ev.slaughtered"

total defective renderings: 622 of 10278 (6%)
```

### 7a. Keys used by live handlers with no string in either locale

| Key | Emitted at | Asked for in |
|---|---|---|
| `ev.tended` | `engine.ts:2408` | livestock §4, chain §3 |
| `ev.slaughtered` | `engine.ts:2431` | livestock §4, chain §3 |
| `ev.wagesInKind` | `engine.ts:2209` | chain §3 |
| `act.tend` | `grammar.ts:73` (hintKey) | livestock §4 |
| `act.slaughter` | `grammar.ts:76` (hintKey) | livestock §4 |
| `good.meat`, `good.livestock` | `engine.ts` textParams | livestock §4, chain §3 |
| `good.water`, `good.stone`, `good.knife`, `good.armour` | `engine.ts` textParams | — |
| `ev.rung.asked` | `engine.ts:1150`, `engine.ts:1297` | bond §2 |
| `ev.rung.refused.{flirt,court,kiss,intimacy}` | `engine.ts:1153` | bond §2 |
| `ev.bond.{parent,sibling,spouse,betrothed,lover,companion,mentor,patron,rival,enemy}` | `engine.ts:1186` | bond §3 |
| `death.childbirth` | written by `birth.ts:340` / `tick.ts:697`, read at `server.ts:921,1179,1268` | — |
| `livestock.{failing,hungryNow,stillGrowing,keepForWinter,ready}` | returned by `slaughterCase`, used at `native.ts:440` | livestock §4 |
| `use.{mill,fodder,...}` | `purposes.note_key`, 19 rows | — |
| `actName.{tend,slaughter,requisition,dispose_estate,provide,settle_keep,lie_with,proposition}` | `server.ts:644,662` | ui §1.1 (for a different five, which did land) |
| `ev.{fieldRanDry,stored,withdrew,withdrewParish,granaryFull,groundBroken,workedTheClearing,groundCleared,workStalled,watered,stoleFromTheParish}` | not yet emitted | seasons §6 |
| `nar.amb.granaryFull`, `nar.amb.granaryBare` | not yet emitted | seasons §6 |

All are missing in **both** `en` and `cs` — this is not a Czech-parity problem.
`missingKeys()` reports `[en] 0, [cs] 0`, which is true and useless: the two dictionaries are
in perfect step with each other and out of step with the code.

### 7b. `ev.wagesMissed` loses its `days` at three of four emit sites

The template needs `{days}` (`i18n/index.ts:464`, `:911`). Four emitters:

| Site | passes `days`? |
|---|---|
| `engine.ts:2226` (wage settled short during `work`) | **no** — `{actor, target, coin}` |
| `engine.ts:2399` (master cannot pay after a shift) | **no** — `{actor, target, coin}` |
| `tick.ts:377` (daily wage pass) | **no** — `{actor, target, coin}` |
| `engine.ts:2743` (the `pay_wages` handler) | yes |

`pay_wages` was invoked 0 times in the whole 120-day run, so **100% of the 106
`WagesMissed` events showed the player a literal `{days}`.** This is `docs/ui-api-requests.md`
§1.2, unlanded.

### 7c. `render()` resolves only five param prefixes

`server.ts:295` resolves a param whose value matches `/^(good|office|phase|bond|imp)\./`.
It does not resolve `stance.`, and `engine.ts:2922` sets
`stance: \`stance.${stance}\``. `stance.accept` etc. **do** exist in both locales
(`i18n/index.ts:65-68`, `:523-526`) — so a `Responded` event would print
"answered stance.accept" verbatim. The run has 0 `Responded` events, so this has not bitten
yet; it will the moment `respond` reaches a player (finding 5).

Same shape at `engine.ts:2805`: `whatKey = good ? \`good.${good}\` : 'coin'`. The bare
`'coin'` is not prefixed, so a coin gift renders the English word `coin` inside a Czech
sentence.

**Smallest change that connects it.** Add the strings (they are all written out in the
request docs); add `days: employment.unpaidDays` at the three emit sites; add `stance` to
the prefix regex at `server.ts:295`.

---

## 8. `impressionKey`'s rung argument is never passed

**What it is.** `relationships.ts:763`:

```ts
export function impressionKey(rel: Relationship, bond: BondKind | null, rung: Rung = 'none'): string
```

`docs/bond-api-requests.md` §7 asked for the third argument to be supplied.

**The evidence.** All five call sites pass two arguments:

```
src/adapter/server.ts:1152   impressionKey(rel, kind)
src/adapter/server.ts:1233   impressionKey(rel, kind)
src/world/engine.ts:893      impressionKey(rel, bond ? bond.kind : null)
src/world/engine.ts:956      impressionKey(after, afterBond ? afterBond.kind : null)
src/world/perception.ts:200  impressionKey(rel, bondKind)
```

**What the world does instead.** `rung` is `'none'` everywhere, so the four branches at
`relationships.ts:770-773` are dead code. These four phrases exist, correct, in both
languages, and can never be shown to anybody:

```
imp.flirtation  "someone you have been circling"
imp.courting    "someone you are courting"
imp.kissed      "someone you have kissed"
imp.intimate    "someone you have been with"
```

**Smallest change that connects it.** Add `rungState(db, viewerId, otherId).reached` as the
third argument at the three viewer-facing sites (`perception.ts:200`, `server.ts:1152`,
`server.ts:1233`). `rungState` is already exported and already used by
`visual/context.ts:135`.

---

## 9. `seasonalPriceTarget` is never called — a sack costs the same in February as in August

**What it is.** `seasons.ts:163`. `docs/seasons-api-requests.md` §2.3 asked for a one-line
substitution in the noon price-drift block.

**The evidence.** `tick.ts:448` still reads:

```ts
const target = reference * pull;
```

and `seasonalPriceTarget` is reachable only from `test/seasons.test.ts` (4 references, 0 in
`src/`). Nothing in `src/` imports it — `tick.ts:47` imports `seasonAt, turnTheYear, yearOf`
and no more.

**What the world does instead.** `PRICE_FLOOR_FACTOR`, `PRICE_CEILING_FACTOR`,
`PRICE_CRISIS_FACTOR`, `SEASONAL_GOODS` and `seasonalPriceFactor` are all unreachable from a
running world. The season exists for supply (`turnTheYear` landed, 6 `Sown` and 5
`FieldsShut` events in the run) and does not exist for price. The pressure that is supposed
to make a granary worth building never appears in a number anybody trades on.

**Smallest change that connects it.** One line, exactly as §2.3 states it — move `scarce` up
a few lines and substitute the call.

---

## 10. The content model is filled and half-read

`docs/content-api-requests.md` §1 landed — `engine.ts:4010` and `:4015` route through
`recipeFor` / `gatherableFor`. **§2 did not.**

**The evidence.**

```
src/content/store.ts:376  improvementCostFor    test-only, 0 src callers
src/content/store.ts:394  throughputFor         test-only, 0 src callers
src/content/store.ts:399  yieldMultiplierFor    test-only, 0 src callers
src/content/store.ts:404  customaryWageFor      test-only
src/content/store.ts:409  referencePriceFor     test-only
src/content/store.ts:415  foodDaysFor           NO CALLER ANYWHERE
src/content/store.ts:425  priceEffectFor        NO CALLER ANYWHERE
src/content/store.ts:431  contentIsSeeded       NO CALLER ANYWHERE
src/content/store.ts:352  maxLevelOf            NO CALLER ANYWHERE
src/content/store.ts:357  buildingLevel         NO CALLER ANYWHERE
```

The hardcoded originals are still what the world runs on:

```
src/world/engine.ts:1395   improvementCost(place.level)
src/world/engine.ts:1503   improvementCost(place.level)
src/world/engine.ts:2105   outputMultiplier(place.level)
src/world/engine.ts:2136   outputMultiplier(place.level)
src/agent/native.ts:1489   improvementCost(place.level)
src/agent/native.ts:1510   improvementCost(p.level).coin
src/agent/native.ts:1545   improvementCost(p.level).coin
```

**What the world does instead.** `building_levels` (100 rows) and `item_types` (16 rows) are
written by `seedContentFromConstants` at world creation and **never read by the running
world**. The only content tables the engine reads are `recipes` (plus `capabilities` and
`building_types` through `recipeFor`'s capability join). The stated point of the model — "a
brewery can cost something a granary does not, without a branch appearing anywhere" — cannot
happen, because the ladder is still a pure function of level with no `kind`.

There is also no `/api/admin/content` route (§4): `grep -n "admin" src/adapter/server.ts`
returns only two comments.

**Smallest change that connects it.** The seven substitutions in §2's table. §2 says do it
last, and that is still right.

---

## 11. `purposes` — 19 rows written, never read, and the note keys do not exist either

**The evidence.** Four of the module's readers have no caller anywhere:

```
src/world/purposes.ts:106  purposesOf     NO CALLER ANYWHERE
src/world/purposes.ts:112  purposesAt     NO CALLER ANYWHERE
src/world/purposes.ts:120  allPurposes    NO CALLER ANYWHERE
src/world/purposes.ts:171  retirePurpose  NO CALLER ANYWHERE
```

`src/` imports only the two writers — `SEED_PURPOSES` (`content/from-constants.ts:31`) and
`seedPurposes` (`seed/village.ts:17`). So `purposes` has a writer, four readers, and every
one of the readers is dead.

```
120-day run:  purposes  19 rows
sample: { id: 'pur_grain_mill', good: 'grain', verb: 'mill',
          where_kind: 'mill', note_key: 'use.mill' }
```

And `use.mill`, `use.fodder` and their siblings are missing from both dictionaries, so even
if a reader existed the answer would be a raw key.

**What the world does instead.** Nothing in perception ever tells anybody what a good is
*for*. `docs/chain-api-requests.md` §4 also notes the table disagrees with `RECIPES` about
the smithy (`ore → iron → tools` vs `ore + wood → tools`), which nobody has had to resolve
because nobody reads it.

**Smallest change that connects it.** `purposesOf(db, good)` in `perception.ts`, beside the
inventory, and the `use.*` strings. Or retire the module and say so.

---

## 12. `UI_EXTRA_KEYS` never reaches `uiStrings()`

`docs/ui-api-requests.md` §2.6 asked for two lines. **One landed and one did not.**

- Landed: `i18n/index.ts:7` imports `UI_EXTRA` and `:931-934` merge it into both dicts. So
  `t(locale, 'ui.accept')` works in both languages.
- Not landed: `server.ts:277-291` still has a hand-written 60-name `keys` array.
  `UI_EXTRA_KEYS` (`ui-strings.ts:33`) has **no caller anywhere**.

**What the world does instead.** ~110 strings, correct in both locales, are in the
dictionary and are never sent to the client. `public/ui-strings.js` — the hand-maintained
browser duplicate the doc says should be deleted — is still load-bearing. The seven keys the
doc names specifically (`accept`, `make_light`, `refuse`, `ignore`, `answer`, `doneToYou`,
`aroundYou`) all exist as `ui.*` and none is in the array.

**Smallest change that connects it.** `const keys = [...UI_EXTRA_KEYS, /* existing */];`

---

## 13. Four tables in `db.ts` with no writer and no reader

```
chronicle  src/core/db.ts:393    0 INSERT  0 UPDATE  0 SELECT  in all of src/
claims     src/core/db.ts:218    0         0         0
goals      src/core/db.ts:304    0         0         0
houses     src/core/db.ts:108    0         0         0
```

Confirmed empty in every world file on disk (`world.sqlite` at tick 42, `long.sqlite` at
tick 232, the 120-day run). `houses` is referenced by `Character.houseId` in the type but
never joined.

`claims` is explicitly load-bearing for something else: `docs/voice-api-requests.md` §5.2
says the rumour system's hop count is a proxy *because* `claims` has no writer, and
`hopsFromConfidence` (`voice.ts:1033`, itself uncalled) exists only to stand in for it.

**Smallest change.** Either give each a writer or delete them from `SCHEMA`. A table in the
schema is a promise about what the world records.

---

## 14. `actionCatalogue()` declares `duration` and never sets it

`src/world/perception.ts:523`:

```ts
export function actionCatalogue(): { type: string; params: string[]; hintKey: string; group: string; duration: number }[] {
  return ACTIONS.map((a) => ({
    type: a.type,
    params: a.params.map((p) => (p.optional ? `${p.name}?` : p.name)),
    hintKey: a.hintKey,
    group: a.group,
  }));
}
```

The return type promises `duration`; the object literal omits it. Node strips types without
checking them, so this ships silently — `JSON.stringify` drops the `undefined` and
`/api/grammar` (`server.ts:538`) returns entries with no duration at all.
`availableActions` **does** set it correctly (`perception.ts:422`), so half of
`docs/ui-api-requests.md` §2.1 landed and half did not. The client's fallback
(`index.html:678` — `DUR[a.type]`, a hand-copied mirror) is still needed for `/api/grammar`.

**Smallest change.** `duration: a.duration,`.

Related, same file: `grammar.ts:127` and `:128` give `requisition` and `dispose_estate`
`group: 'office'`, which is not one of the five values `ActionDef.group` allows. The client's
`GROUP_TO_BUCKET` (`index.html:663`) has no `office` entry, so both would fall through to the
`work` bucket — invisible today only because neither verb ever reaches the client (finding 5).

---

## 15. `stalledClearings` has no caller

`seasons.ts:884`, zero references anywhere. `docs/seasons-api-requests.md` §2.5 asked for it
in `tick.ts`. Abandoned public work is never announced. Moot until finding 2 is fixed —
listed so it is not forgotten when it stops being moot.

---

## 16. `missingKeys()` has no caller — the comment says otherwise

`i18n/index.ts:964` is documented "used by a test so translations cannot silently rot."

```
$ grep -rn "missingKeys" src/ test/ scripts/ public/
src/i18n/index.ts:964:export function missingKeys(): Record<Locale, string[]> {
```

Same for `voiceKeys()` (`voice-strings.ts:352`, "so a test can check the two locales stay in
step") — no caller. Only `BOND_KEYS` is actually checked, by `test/bonds.test.ts:721`.

Both dictionaries happen to be in step right now (verified: `[en] 0, [cs] 0`; voice-strings
116/116). Nothing guards it. And as finding 7a shows, locale *parity* is the wrong invariant
anyway — what is missing is missing from both.

**Smallest change.** A test that asserts `missingKeys()` is empty **and** that every
`hintKey` in `ACTIONS`, every `actName.<type>`, and every literal `textKey` in `engine.ts`
resolves to something other than itself.

---

## 17. Dead helpers, for completeness

Zero references anywhere including their own file. Ranked noise — none of these is a system,
but each is a line somebody will trust and shouldn't.

**Probably wanted, currently silent:**

```
src/world/granary.ts:225   holdingsOf          the one number a player in February needs (seasons §7.2)
src/world/granary.ts:775   daysOfEatingLeft
src/world/granary.ts:261   parishStoreTotal
src/world/employment.ts:244 staffingLevel
src/world/estate.ts:206    publicPlaces
src/world/estate.ts:214    canAfford
src/world/skill.ts:122     shiftsToLearn
src/world/skill.ts:127     masteryWorth
src/world/birth.ts:669     keptBy
src/world/livestock.ts:156 dayMealsStanding
src/agent/beliefs.ts:124   toldAbout
src/agent/beliefs.ts:163   delusion
src/world/relationships.ts:233 endBond          bond doc: "nothing breaks a bond" — still true
src/world/relationships.ts:118 relationshipsOf
src/world/relationships.ts:1188 mutualAttraction
src/visual/dataset.ts:419  imagesInSlot
src/visual/identity-record.ts:170 withoutIdentity
src/content/store.ts:203   retireBuildingLevel
```

**Reachable only from `test/` — a rule the tests prove and the world never runs:**

```
src/world/granary.ts:559   rationFor
src/world/granary.ts:577   sacksForTheWinter
src/world/granary.ts:752   villageProvision
src/world/seasons.ts:526   harvestOutlook
src/world/skill.ts:261     costOfLeaving
src/world/skill.ts:279     callingOf          nothing ever tells anyone their trade
src/world/wages.ts:191     costPerDayFed
src/world/birth.ts:250     childAppetite
src/content/validate.ts:466 contentCounts
src/content/from-constants.ts:436 validateConstants
```

**Genuinely spare:**

```
src/core/util.ts:64,83,88  approach, fmtCoin, weightedPick
src/core/nature.ts:71,79,209 HUMAN_EFFECTIVE, NATIVE_ONLY, natureOrNull
src/world/clock.ts:22      PHASES_PER_DAY
src/world/grammar.ts:188   GRAMMAR_VERSION    "changing this set changes the rules" — nothing reads the version
src/world/tick.ts:67,71    queueIntent, pendingCount
src/agent/llm.ts:119,182,239,272,494  localConfigured, clearLlmCache, resetLlmStats, resetBreaker, localHealth
src/world/birth.ts:273     YEARS_PER_DAY
```

Also: `HANDLERS.intimacy` (`engine.ts:3298`) can never fire. It is a deliberate back-compat
alias, but `execute()` calls `validateShape` **before** the handler lookup
(`engine.ts:787`), and `intimacy` is not in `ACTIONS` — so any intent of that type is
refused with `unknown_action` and never reaches the alias. Harmless; the comment above it is
wrong about why.

---

## Requests-doc scoreboard

| Doc | Landed | Not landed |
|---|---|---|
| `chain-api-requests.md` | §0 `bequeath` (verified: 0 food in corpses at day 121), §1 `seedContentFromConstants`, §2 `FOOD_VALUE = FOOD_DAYS` | §3 all six strings |
| `bond-api-requests.md` | §1–2 `rungHandler`, §3 `applyConsequences` (8 of 9 kinds), §4 consent path, §5 `nextRung` in native, §6 dictionary merge | §7 `impressionKey` rung arg |
| `seasons-api-requests.md` | §0.6 the minting block is gone, §2.1 `turnTheYear`, §2.2 spoilage, §2.4 relief (runs, distributes nothing), §5.7 `harvestUrgency` | §2.3 seasonal price, §2.5 stalled work, §3 four verbs, §4 four handlers, §5.1–5.6 native candidates, §6 strings, §7 perception, §8 server |
| `livestock-api-requests.md` | §1 `tend`, §2 `slaughter`, §3 native scoring | §4 every string |
| `content-api-requests.md` | §1 recipe/gatherable resolution, §3 seed | §2 the ladder, §4 admin API |
| `ui-api-requests.md` | §1.1 the five `actName` keys, §2.1 half (`availableActions` only), §2.6 half (dict merge only) | §1.2 `days`, §1.3 arrival gap, §2.2 `blocked`, §2.3 `self.busy`, §2.4 `self.employment`, §2.5 `respond`, §2.6 `uiStrings` array, §2.7 profile `ui` |
| `visual-api-requests.md` | §1a `.png` → `artUrl` | §2 `resolveImage`, §3 private slot, §4 content image route |
| `voice-api-requests.md` | §1 `warmVoices`, §2a ambient, §2b felt | §2c `said`, §3a `voiceNow`, §4 `voiceStats` |

---

## Method notes, so this can be re-run

Scratch scripts (not committed) under the session scratchpad:

- `exports3.mjs` — every `export function` / `export const` in `src/`, each name matched
  word-boundary against every line of every `.ts`/`.js` in `src/`, `test/`, `scripts/`,
  `public/`, with the declaration line excluded. Three modes: `nocaller` (zero references
  anywhere), `testonly` (no `src` caller and no self-call), `nosrc` (module-internal only).
  Caveat: matches comments, so **every finding above was re-checked with a direct grep**.
  Two entries in an earlier draft (`applyJealousy`, `RUNG_RULES`) were false positives caught
  that way and are not in this report.
- `tables.mjs` — every `CREATE TABLE` against every `INSERT`/`UPDATE`/`SELECT`/`DELETE`.
- `i18n.mjs`, `i18n2.mjs` — literal keys and dynamic key families (`good.*`, `actName.*`,
  `ev.bond.*`, …) against the merged dictionaries in both locales.
- `render.mjs` — renders every distinct `(text_key, text_params)` in a world file through a
  mirror of `server.ts render()` and flags whole-key returns, unfilled `{placeholders}` and
  unresolved `prefix.key` params. This is the highest-signal probe in the set and is worth
  keeping as a test.
