# Player-side audit — what the world says, and what it means

**Date:** 2026-08-28 · **Locale under test:** `cs` first, `en` second, every panel in both.
**World:** a private `--fresh` world on port 8791 (`--db`/`--accounts` pointed at a
scratch directory), so nothing here touched the instance on 8787.

**Method.** Every finding below was **observed happening**, not reasoned about.
`public/index.html`'s real inline script was loaded into a DOM shim under
`node:vm` together with `public/ui-strings.js`, pointed at the live server, and
driven through its own functions — `refresh()`, `paintHud()`, `paintActs()`,
`form()`, `outcomeHtml()`, `paintStreams()`, `loadMap()`, `showPlace()`,
`openWho()`, `loadLife()`, `loadChronicle()` — with every rendered panel dumped
in both locales. Refusals were produced by actually submitting all 52 verbs.
Death was reached by starving a character for 44 phases.

**Ranked by how often a player hits it.** Fixes marked **APPLIED** are in the
three files this audit owns (`public/index.html`, `public/ui-strings.js`,
`src/i18n/index.ts`). Fixes marked **REQUEST** need a file it does not.

`node --no-warnings --test test/onboarding.test.ts` — 13 pass, 0 fail, after the
changes.

The **full** suite is 167/169 after the changes. The two failures are both in
`test/chain.test.ts`, which imports no i18n and no client code, and they are
about the simulation rather than about anything in this audit:

```
✖ bread is baked, and it is baked more than once, on every seed
  seed 7: the oven was lit 4 times in 44 days; the bread chain is not running
✖ theft is rare because people can eat, not because it was made expensive
  seed 20260827: 122 thefts in 44 days
```

That is the same thing this audit met from the player's side (§12, last bullet):
by day 40 every counter in the village is empty, and by day 68 most of the
village is dead of hunger. Somebody is in `engine.ts` / `tick.ts` / `village.ts`
today; this is theirs, not ours, but it is the loudest thing wrong with the game
right now and it is worth their knowing that a player feels it as "there is
nothing to buy and I starved with coin in my purse".

---

## 1. Every refusal reached the player as a mechanism, not a situation — APPLIED

This is Jan's `Tohle nešlo: missing_param` and his `Tohle nešlo:
bond.block.skipped`, and they are the same defect with three faces. `/api/act`
answers a refusal in three shapes and **none of them was a sentence a player
should read**:

| shape | example from the running world | what the player saw |
|---|---|---|
| shape error: `{code, error}`, **no `reason`** | `{"code":"missing_param","error":"Missing parameter \"good\"."}` | `Tohle nešlo: missing_param` |
| state refusal: `{code, reason}` | `{"code":"not_owner","reason":"Central Square is not yours to build on."}` | `Tohle nešlo: Central Square is not yours to build on.` |
| bond rung: `reason` **is a translation key** | `{"code":"refused","reason":"bond.block.notDrawn"}` | `Tohle nešlo: bond.block.notDrawn` |

The client did `r.reason \|\| msg(r.code)`, and `msg()` was a hardcoded
English-only object covering **eleven account errors and nothing else** — so
every one of the ~70 engine codes fell through to `[c] \|\| c`, printing the bare
code.

Measured against the live grammar: **14 of the 52 verbs** answer with a code and
no reason at all (`buy`, `repay`, `demand_repayment`, `seize_collateral`,
`forgive_debt`, `hire`, `dismiss`, `respond`, `accuse`, `teach`,
`public_works`, `claim_office`, `support`, `distribute_relief`, `found`,
`donate`), so a bare code was the *normal* outcome of a mistyped act. And the
bond keys were still leaking: `kiss` on a stranger returned
`bond.block.notDrawn` verbatim on 2026-08-28, even though both languages of
that string had by then been merged into `DICTS`. The strings were reachable;
nothing was reading them.

**Fix (applied).** `public/ui-strings.js` gained `window.WORLD_WHY` — 104 keys ×
2 locales: one line per refusal code, plus the `bond.block.*` / `bond.refuse.*`
/ `bond.consent.*` keys under their own names so a leaked key still renders as
prose, plus the account errors that used to live in the script. `index.html`
gained `refusal(r)`, which prefers, in order: a leaked key it can render → the
translated code → the engine's English sentence → a generic line. It is now the
only door: `outcomeHtml()`, the `act()` toast, the "what came of it" stream and
`msg()` all go through it.

Before → after, from the real client, Czech:

```
buy   {}                       Tohle nešlo: missing_param
                            →  Tohle nešlo: nevybral(a) jsi, co je k tomu potřeba
improve {}                     Tohle nešlo: Central Square is not yours to build on.
                            →  Tohle nešlo: tohle místo ti nepatří
kiss  (stranger)               Tohle nešlo: bond.block.notDrawn
                            →  Tohle nešlo: Takhle by to nepochopil(a).
bogus verb                     Tohle nešlo: unknown_action
                            →  Tohle nešlo: nic takového se dělat nedá
```

**REQUEST — `src/adapter/server.ts`.** Two lines would make the client's map a
courtesy rather than a load-bearing part:

```ts
// line 703 — a shape error carries no `reason`, so the client had nothing but the code.
if (!shape.ok) return json(res, 400, { error: shape.reason, code: shape.code, reason: shape.reason });

// line 785 — the engine hands back `reasonKey` precisely so the adapter can render it.
if (!outcome.ok) {
  world.recordIntent(intent, false, outcome.reason, null);
  return json(res, 200, {
    ok: false,
    code: outcome.code,
    reason: outcome.reasonKey ? t(locale, outcome.reasonKey) : outcome.reason,
  });
}
```

The second one matters most: `engine.ts:1144` writes the comment *"Handing the
adapter a key it can render is the difference between 'That is not the next
thing between them' and `bond.block.skipped`"* — and then the adapter does not
render it.

---

## 2. The "what came of it" stream still speaks English — REQUEST

The `Co vzešlo z toho, cos udělal(a)` panel keeps every refused act you made,
permanently. Observed in a Czech session:

```
pracovat · odmítnuto     No work at Central Square.
políbil(a) ji/ho · odmítnuto  Hale Dorn is not here.
jít · odmítnuto          No such place.
```

`youDid` comes from the `intents` table, which stores `reject_reason` — the
engine's English — and **not the code**. So there is nothing for the client to
translate. `refusal()` now catches the bond keys stored there, and falls back to
the English sentence for the rest, which is the best the client can do.

**REQUEST — `src/adapter/server.ts` + the `intents` schema.** `recordIntent`
already has `outcome.code` in hand at the call site (`server.ts:784`,
`engine.ts:702`). Storing it in a `reject_code` column and sending it as
`code` on each `youDid` entry would make this panel Czech with no further
client change — `refusal()` already prefers the code.

---

## 3. The buy button over an empty shelf — APPLIED

Jan's original click. The empty-shelf message *was* written (`form()` renders
"na pultě tu nic není" instead of a text box), but **two things around it were
still wrong**, so pressing "koupit" still produced `missing_param`:

1. **The gate was dead code.** `closedActions()` had:
   ```js
   const closed = (type, why) => { if (!have.has(type)) out.push({ type, why }); };
   ...
   else if (sellsHere(o.place.id).length === 0) closed('buy', U('gateShelfEmpty'));
   ```
   `closed()` deliberately says nothing about a verb the world is offering — and
   the world *does* offer `buy` at the bakery, because the bakery has a price
   list. So the branch could never fire, and the button was live. Verified at
   `pl_bakery` with `sells: bread 0 @ 1.9, flour 0 @ 2.4`: the Work tab read
   `koupit hned`.
2. **The form's submit button was enabled with no control to fill.** The field
   said "the shelf is empty" and the button next to it said "koupit".

**Fix (applied).** `closedActions()` now returns `{ shut, gates }`; `gates`
overrides a verb the world *is* offering, and `paintActs()` puts the reason
where the price would be rather than adding a second button. And `form()`
tracks fields it could not build (`dead[]`) and disables submit when any
**required** one is among them, with `cannotAsIs` in place of the time cost.

```
Work tab, bakery:  koupit hned            →  koupit tady mají prázdný pult
Buy form:          [koupit] enabled       →  [koupit] disabled
                   "zabere hned"          →  "odsud ne — není z čeho vybrat"
```

This guard also closes `accuse` and `support` with nobody in the room and
nobody known (both are offered everywhere, since they reach across the
village), and `sell` when you are carrying nothing the counter buys.

---

## 4. "Three ales in your bag" was the wrong half of the fix — APPLIED

The vitals panel had been taught to say "{n} meals in your bag — eat" instead of
"došlo jídlo" when you carry food. It counted the wrong things:

```js
const EDIBLE = ['bread', 'meat', 'ale'];
```

`engine.eat` looks for `['bread', 'meat', 'grain']` and wants `stock >= 1`.
**Ale is not food to this world.** So the panel that was written to stop saying
"you have no food" to a man with three ales now offers him "máš u sebe 3 jídla
— najez se", and the next click answers `no_food`. Grain, which *is* food, was
not counted at all.

Separately, `closedActions()` gated `eat` on `inventory[g] > 0`, so a character
carrying **0.84 of a loaf** (observed at tick 153 of a starving run) had an open
"najíst se" button that could only be refused.

**Fix (applied).** One list, `MEALS = ['bread','meat','grain']`, mirroring the
engine, and `mealsInBag()` counting whole units. The HUD and the gate read the
same number. Observed after the fix, at 0.84 bread: `najíst se — nemáš co jíst`.

---

## 5. Raw internal identifiers printed as interface text — APPLIED

Six places where a field out of `src/core/types.ts` or `src/world/grammar.ts`
reached the screen in **both** languages.

| where | was | now (cs) |
|---|---|---|
| ambient stream, in the "when" slot | `Moved` / `Spoke` / `Ate` on every line | *(dropped — see below)* |
| under the place title, and the map panel heading | `square`, `brothel`, `retreat`, `pasture`, `well`, `quarry` | `náměstí`, `dům, kde se za společnost platí`, `soukromé útočiště`, … |
| badge beside every name (who-sheet, folk strip, chronicle, map) | `native` / `human` / `external` | `zdejší` / `hráč` / `vlastní mysl` |
| every form field label and placeholder | `good`, `qty`, `crime`, `contract`, `subject`, `office`, `beast` | `co`, `kolik`, `z čeho ho viníš`, `který dluh`, `na co`, `který úřad`, `které zvíře` |
| buy/sell dropdown options | `bread`, `flour` | `chléb`, `mouka` |
| shelf list on the place panel | `bread 1.9 mincí` | `chléb 1.9 mincí` |

The ambient stream was the loudest: `<span class="when">${esc(e.type)}</span>`
put the internal event enum in a slot styled and positioned as a timestamp, on
**every line of the busiest panel on the page**. `eventsText` carries no tick
and no day, so there is nothing true to put there; the honest answer is nothing,
and that is what it renders now.

`goodName()` was reading `good.*` out of the server's `ui` object, and
`uiStrings()` sends **not a single one** — so goods were their bare English ids
in Czech and in English alike. `window.WORLD_NOUNS` in `ui-strings.js` is the
floor under all three families (`good.*`, `kind.*`, `mind.*`), and
`window.WORLD_PARAMS` is the floor under the field labels.

**REQUEST — `src/adapter/server.ts:276`.** These belong in `uiStrings()`, which
is where the client looks first. Adding the `good.*` keys (16), `kind.*` (20)
and `mind.*` (3) to the key list would retire the client-side copies.

---

## 6. Strings that existed nowhere, in either language — APPLIED

Found by diffing the live `/api/grammar`, `/api/observe` and the chronicle
against `DICTS`:

- **Six goods had no name at all**: `meat`, `water`, `stone`, `knife`, `armour`,
  `livestock`. `render()` resolves any `good.*` param through the dictionary, so
  a good with no entry comes back as its own key, and the chronicle printed —
  in Czech — `Hale Dorn se najedl(a) (good.meat), +2 dní.` Now `(maso)`.
- **Eight verbs had no `actName.*`**: `tend`, `slaughter`, `requisition`,
  `dispose_estate`, `provide`, `settle_keep`, `lie_with`, `proposition`. The
  server sends the key as the label; the client's floor turns `actName.lie_with`
  into `lie with` — still an English identifier on a button in a Czech session.
  Now named in both locales, in `src/i18n/index.ts` and in `WORLD_VERBS`.
- **Two hints did not exist**: `act.tend` and `act.slaughter` were served as the
  literal strings `act.tend` and `act.slaughter` in the button tooltip — the
  `bond.block.skipped` defect again, in a quieter place.
- **`ev.wagesInKind` had no entry**, so a wage paid in bread appeared in the
  chronicle as the string `ev.wagesInKind`. Now written in both locales.

`missingKeys()` reports 0/0 both ways before and after; the gap was never
*between* the dictionaries, it was between the dictionary and the code emitting
keys into it. `voice-strings.ts` is clean: 116 keys, both locales, no gap.

---

## 7. `ev.wagesMissed` prints `{days}` — REQUEST (confirmed)

Confirmed in the live chronicle, in both locales:

```
Dren Coll nemá čím zaplatit Ivo Sarn. Dluží už {days} dní mzdy.
Orin Vask cannot pay Kirr Dala. That is {days} day(s) owed.
```

The string is right. Three of its **four** emit sites do not pass `days`:

- `src/world/engine.ts:2225` — `textParams: { actor, target, coin: … }`
- `src/world/engine.ts:2398` — `textParams: { actor, target, coin: due }`
- `src/world/tick.ts:376` — `textParams: { actor, target, coin: Math.round(w.amount) }`

Only `engine.ts:2739` (the `pay_wages` handler) passes it, which is why it looks
intermittent. **REQUEST:** add `days: employment.unpaidDays` (engine) and
`days: w.employment.unpaidDays` (tick) to those three. Example for `tick.ts:376`:

```ts
textParams: {
  actor: employer.name,
  target: employee.name,
  coin: Math.round(w.amount),
  days: w.employment.unpaidDays,
},
```

A full sweep of every rendered string in `/observe`, `/profile`, `/map`,
`/world`, `/chronicle`, `/who`, `/bonds`, `/natures` and `/grammar`, in both
locales, found **no other unsubstituted placeholder**.

---

## 8. The scene and the travel tab contradict each other — REQUEST

At The Bakery the narration says:

> Odsud se dostaneš do: Central Square, The Mill, The Well.

and the Travel tab, on the same screen, offers **eighteen** destinations, all
but Meridan Market marked "kousek cesty". Both come from the same world, by
different routes: `perception.ts:341` builds `nar.exits` from
`world.exits(placeId)` (the adjacent doorways), while `server.ts:668` builds
`exits` from `pathTo()` to **every** place, and the intra-village roads cost 0
phases — so walking anywhere is free and the doorway list means nothing.

A player reads the scene, believes there are three ways out, and finds
seventeen. **REQUEST — `src/world/perception.ts:339-342`:** either drop
`nar.exits` (the Travel tab is the honest surface and it is one click away), or
build it from the same list the tab uses. Naming three of eighteen is the one
option that misleads.

---

## 9. Verbs whose form cannot be filled in — PARTLY APPLIED

`form()` renders any parameter it does not recognise as
`<input placeholder="…">`. For four verbs the parameter is a **database id** the
player has no way to see:

- `repay`, `demand_repayment`, `seize_collateral`, `forgive_debt` → `contract`

The label now reads `který dluh` instead of `contract`, and the debt verbs are
only offered when the world offers them — but a free-text box asking for a
contract id can still only be filled by accident. These four verbs are
**unusable from the browser client** as things stand.

**REQUEST — `src/adapter/server.ts`.** `/api/observe` would need to send the
player's active contracts (id, the other party's name, the amount, the due day)
so the client can render a `<select>`. The same is true of `beast` for
`slaughter`. Everything else (`crime`, `subject`, `what`, `name`, `how`) is
genuinely free text or a small enum and reads fine now.

---

## 10. The six new places — all fine

The Well, The Quarry, The Common, The Lantern House, The Ridge and Hollowell
House all render, are all reachable from Central Square, and all appear on the
map with art, roads and an owner where they have one. After fix 5 they also say
what they are: `studna`, `lom`, `pastvina`, `dům, kde se za společnost platí`,
`soukromé útočiště`, `panské sídlo` (they read `well`, `quarry`, `pasture`,
`brothel`, `retreat`, `manor` before).

**The Ridge behaves correctly.** Standing in it, the client renders:

> Jsi v The Ridge. Je poledne dne 32. Nikdo další tu není. Odsud se dostaneš do:
> Hollowell House, The Woods.

Nobody, nothing around you, and the folk strip says `Nikdo tu není` — presented
as an empty room, not as an error and not as a loading state. `perception.ts`
returns `events: []` for a shelter, and `paintStreams()` renders that as
`Nic se neděje.`, which is the right sentence for a room the world is not
watching.

One thing that is **not** a defect but reads as one: place names are English in
a Czech session (`The Well`, `Hollowell House`). `seedVillage()` takes a locale
and the world was seeded with `--locale en`; the names are data in the `places`
table, not strings. Worth a decision, not a fix here.

---

## 11. Death, and the states around it

Reproduced by starving a character for 44 phases. What actually happens:

- The approach is well signposted. From day 66 the scene reads *"Nejedl(a) jsi
  celé dny a na nic jiného nemyslíš. Zbývá ti 2 dní a obvyklé cesty selhaly."*,
  the food vital goes red, and the frame counts down through `-5`, `-6`.
- On death, `/observe`, `/profile` and `/who` all 401 with `not_embodied`.
  `refresh()` hides the HUD, drops to the entry screen and calls `showCreate()`,
  which reads the nick out of `localStorage['world.lastChar']` — written on the
  last successful refresh, exactly so this moment is not silent. The player sees:

  > **Dead88495 už ve světě není.**
  > Víc ti odsud svět neřekne — ale kronika si pamatuje všechno, co Dead88495 udělal(a).

  Then character creation, in Czech, with the natures list. **This works.** It is
  not a raw 401 and it is not a blank page.
- The day and the cause are not named, because the world does not tell a player
  without a body. `uiStrings()` already ships `ui.died` (`Died on day {n}`) and
  `ui.causeOfDeath`, and the chronicle *does* carry the line (*"Dead88495
  zemřel(a) hlady, 7 dní po posledním jídle."*) — the client just has no
  endpoint that will hand it over.

  **REQUEST — `src/adapter/server.ts`.** Let `/api/me` return the last character's
  `{ nick, diedTick, causeKey }` when `characterId` is null. It is public
  information — the chronicle prints it to everybody — and it would turn a
  correct-but-thin epitaph into the one a player wants.

---

## 12. Smaller things, verified but not fixed

- **Czech plurals are wrong in the 2–4 range**, everywhere a count meets a noun:
  `jídlo na 3 dní` (should be `dny`), `3 fází na cestě` (`fáze`), `zbývají 2
  fáze`, `Zbývá ti 2 dní`, `+3 dní`. Affects `daysOfFood`, `journeyOf`,
  `costPhases`, `phasesLeft`, `starvingFor`, `nar.starvingDesperate`, `ev.ate`
  and a dozen event strings. Not fixed because `t()` has no plural machinery and
  half-fixing it in one file would make the wording inconsistent with the other.
  A `plural(n, one, few, many)` helper in `src/i18n/index.ts` would cover all of
  them at once.
- **`myFacts` prints the label twice**: `jídlo — jídlo na 3 dní`. The panel adds
  its own `food` key in front of `foodWord()`, which already begins with the
  word.
- **`ev.paidForCompany` had a coin figure with no unit** — `{actor} pays
  {target} {coin} for the evening` / `{coin} za večer`, the only such string in
  the dictionary. **APPLIED**: now `{coin} coin` / `{coin} mincí`. Every other
  `{coin}`, `{price}` and `{wage}` in both locales already carries its unit.
- **The shelf display is right and worth keeping.** `showPlace()` renders
  `chléb · 1.9 mincí · došlo` — the price and the stock as two separate facts.
  The `bread 3` defect (where 3 was the price and read as the stock) is fixed
  and did not regress.
- **The economy of a long-running world is a problem a player meets as an
  interface problem.** By day ~40 of a `--fresh` world every shop held 0 stock,
  and my test character starved to death with 19 coin in his purse while the
  scene told him *"obvyklé cesty selhaly"*. Nothing in the client is lying —
  `buy` is correctly gated everywhere — but "there is nothing to buy anywhere in
  the village" is a state the world should probably not reach, and it is outside
  this audit's files.

---

## Files changed

| file | what |
|---|---|
| `public/ui-strings.js` | `WORLD_WHY` (104 refusal codes and leaked keys × 2 locales, incl. the account errors moved out of the script); `WORLD_PARAMS` (26 × 2, form field labels); `WORLD_NOUNS` (39 × 2, `good.*` / `kind.*` / `mind.*`); 10 verb names added to `WORLD_VERBS` × 2; `cannotAsIs` × 2 |
| `public/index.html` | `refusal()`, `noun()`, `paramLabel()`, `whyText()`; `msg()` reduced to a call into `refusal()`; `closedActions()` returns gates that can close an *offered* verb; `form()` disables submit on an unfillable required field and localises its labels and its good list; `paintHud()` counts only meals the engine will eat; ambient stream no longer prints the event enum; `kind`/`mind` routed through `noun()` at all seven sites |
| `src/i18n/index.ts` | 6 `good.*`, 8 `actName.*`, 2 `act.*` hints, `ev.wagesInKind` — all in both locales; unit added to `ev.paidForCompany` in both |

Nothing else was touched.
