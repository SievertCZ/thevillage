# arch-05 — the action surface, the hints, and who the player is

Read-only audit of `C:\Users\Jan\PhpstormProjects\Living Village`.
Nothing in the repo was modified. Measurements were taken against a private
world on **port 8831** with `--db`/`--accounts` under the scratch directory;
port 8787 and `data/world.sqlite` were never touched. The board counts in §1
were produced by calling the **real** `availableActions()` from
`src/world/perception.ts` against a *copy* of the scratch database
(`scratchpad/maxboard.mjs`), and cross-checked against the live
`/api/observe` payload (`scratchpad/probe.mjs`).

---

## 1. What the player is actually offered, and when

### 1.1 The grammar

`src/world/grammar.ts:60-235` — **63 verbs**, one flat `ACTIONS` array. Each
carries `duration`, `params`, `visibility`, `weight`, `requiresCoPresence`,
`hintKey`, `group`. **27** of them are `group: 'social'`.

Two of them (`requisition` at `grammar.ts:141`, `dispose_estate` at
`grammar.ts:154`) declare `group: 'office'`, which is **not in the declared
union** `'physical'|'economic'|'social'|'institutional'|'creative'`
(`grammar.ts:50`). Node strips types without checking them, so this never
fails — but the client's `GROUP_TO_BUCKET` (`public/index.html:1424`) has no
`office` key, so both verbs silently fall through to the *work* tab. Measured:
they do (§1.3, scenario 3).

`actionCatalogue()` (`perception.ts:641-648`) declares a `duration` field in
its return type and never emits one. That is why `public/index.html:1400-1409`
still keeps a hand-written `DUR` mirror of 40 durations, and why
`/api/grammar` (`server.ts:993-1000`) is duration-less.

### 1.2 How `availableActions` decides

`src/world/perception.ts:455-637`. It is a **single linear pass of `if`
statements over world state**. There is no notion of who you are talking to,
what was just said, whether a conversation is open, or how far anything has
escalated — with exactly one exception (the bond ladder, below).

The `add()` helper (`perception.ts:464-484`) does two things: it drops a verb
whose `AGE_GATE` you fail, and it copies `hintKey` + `duration` off the
grammar row. Optionally it stamps `blocked: true` + `blockedReasonKey`.

The gates, in the order they are applied:

| gate | verbs | file:line |
|---|---|---|
| unconditional | `wait`, `rest`, `accuse` | 486-487, 606 |
| exits exist | `move` | 488 |
| inventory non-empty | `eat` | 489 |
| place has a `RECIPES` entry | `work` | 490 |
| place is `GATHERABLE` | `gather` | 491 |
| any priced good here | `buy` (+`sell` if carrying) | 493-502 |
| you own this place | `set_price` | 503 |
| **anybody else present** | `speak`, `ask_about`, `comfort`, `promise`, `threaten` | 505-510 |
| present + (inventory or coin) | `give`, `gift` | 511-514 |
| present + coin ≥ 5 | `lend` | 515 |
| present + you ≥ 18 + any adult present | `flirt` | 530 |
| present + `nextRung()` | `court` / `kiss` / `lie_with` | 536-548 |
| present | `respond`, `teach` | 553-555 |
| present + coin ≥ 10 | `bribe` | 556 |
| present + brothel + ≥18 + coin ≥ 3 | `proposition` | 559-561 |
| granary + keepable goods / holdings | `store`, `withdraw` | 566-569 |
| pasture with a herd / your beast | `tend`, `slaughter` | 572-575 |
| `office === 'bailiff'` | `dispose_estate`, `requisition`, `levy_tax`, `public_works` | 579-582, 630-633 |
| open child support + present | `provide`, `settle_keep` | 585-588 |
| you own the place + present | `hire`, `dismiss`, `pay_wages` | 592-596 |
| employed | `quit` | 597-599 |
| place owned by somebody else + you unemployed | `seek_work` | 603-605 |
| present + **you believe *anything* social** | `gossip` | 609 |
| your contracts | `repay`, `demand_repayment`, `forgive_debt`, `seize_collateral` | 611-618 |
| place owned by somebody else | `steal` | 620 |
| present + **starving-desperate** | `assault` | 623 |
| any of bailiff/baker/miller vacant | `claim_office`, `support` | 624-631 |
| hold an office or own a place | `distribute_relief` | 634 |
| coin ≥ 80 / ≥ 5 | `found` / `donate` | 635, 636 |
| own the place, level < 5 | `improve` | 638 |

**Not one of these gates is per-target.** `others.length > 0` is the whole of
the social condition for eleven verbs. Standing in a square with three people
opens the same eleven buttons whether you have known one of them for a hundred
days or arrived four seconds ago.

### 1.3 How many verbs can face a player at once — measured

`availableActions()` run against the real world, four situations:

```
### freshly joined, Central Square, 3 people   -> total 18
   person  13  speak ask_about comfort promise threaten give gift lend flirt respond teach bribe accuse
   work     1  donate
   self     3  wait rest eat
   move     1  move

### in the bakery (owned by ch_mara), 500 coin, 4 adults  -> total 24
   person  14  (+ seek_work)

### same + holding the bailiff's office + owning the shop -> total 32
   person  15  (+ hire, dismiss; − seek_work)
   work    10  work buy sell set_price dispose_estate requisition pay_wages found improve donate
   office   3  distribute_relief levy_tax public_works

### brothel, 500 coin, 4 adults, every office vacant      -> total 24
   person  16  speak ask_about comfort promise threaten give gift lend flirt
               respond teach bribe proposition seek_work accuse support
```

> **Sixteen person-verbs beside one woman is not an exaggeration — it is
> reproducible.** Jan counted sixteen; the engine produces sixteen. And the
> ceiling is higher: add `gossip` (one social belief), a ladder rung
> (`court`/`kiss`/`lie_with`), `assault` (desperate hunger) and
> `provide`/`settle_keep` (an unpaid child) and the *person* bucket reaches
> **~21 simultaneous buttons**.

The client does not cap this. Two surfaces render the whole person bucket:

- **`paintActs()`**, `public/index.html:2262-2317` — the "More options" drawer's
  *person* tab. `byBucket` is built from `all` (open + client-derived closed)
  with **no reference to `ACT_WHO`**, the person actually selected at
  `index.html:2296`. The pivot exists and is used only to preselect the who-field.
- **`openWho()`**, `public/index.html:2949-2958` — a villager's own page:
  `(OBS.availableText||[]).filter(a => bucketOf(a.type) === 'person')`, every
  one drawn as a button. **This is the sixteen-button wall.**

The only concession to "what makes sense right now" is `paintPrimary()`
(`index.html:2163-2185`): `PRIMARY_ORDER` ranks eleven verbs and shows the top
**four**, plus "Go elsewhere" and a "More options (N)" button carrying the
whole count. It is a *sort*, not a disclosure rule — and it is bypassed
entirely on the person page.

### 1.4 Is there any conversational state at all?

**Almost none, and none of it reaches the board.**

- **`messages`** (`src/core/db.ts:432-444`) — `from_id`, `to_id`, `text`,
  `register`, `sent_tick`. Every line said between two people is stored. It is
  read in exactly three places: `perception.ts:271-294` (`heard`, undelivered
  only), `/api/who`'s `conversation` (`server.ts:2110-2119`, the whole history
  in order), and `buildDossier.exchange` (`speech.ts:185-198`, last 6 lines
  within 8 ticks). **`availableActions` never opens this table.**
- **`relationships`** (`db.ts:246-256`) has `interactions` and
  `last_interaction_tick`. Neither is read by `availableActions`.
- **`nextRung()`** (`relationships.ts:2365-2407`) is **the one piece of
  escalation state that already drives what is shown**: perception calls it per
  present person (`perception.ts:536-548`), shows the *next* rung only, and
  greys a rung that is merely waiting on the clock. This is precisely the
  progressive-disclosure mechanism Jan is asking for — already built, already
  wired, and applied to exactly one ladder out of the whole grammar.
- **`socialKnowledge()`** (`beliefs.ts:314-329`) returns typed propositions
  (`works_for`, `stole`, `skimmed`, `owes`, `took_bribe`, `courting`,
  `lied_to`) with `subject`, `object`, `confidence`. This is exactly the raw
  material for *"Hint at what you know ⚠"*. It is currently used as a **boolean**:
  `socialKnowledge(world, self.id, 1).length > 0` → show `gossip`
  (`perception.ts:609`). Not "do you know something about *her*" — "do you know
  anything at all".

There is no `conversation` row, no "we are currently talking", no topic, no
"she mentioned her husband". A conversation exists only as a list of message
rows and only inside the LLM prompt.

---

## 2. Is progressive disclosure possible without breaking anything?

**Yes. Narrowing what is shown is provably safe.**

Evidence:

1. `perception.ts:450-454` states it: *"The list is a convenience and a UI
   affordance, not the security boundary — the boundary is the precondition
   check in the engine."*
2. `/api/act` (`server.ts:1226-1330`) does `validateShape()` and then
   `execute(world, intent)`. It **never consults `obs.available`**. Grep for
   `availableActions` across `src/` and `test/` returns two hits: the
   definition, and `actionCatalogue` (a different function). `observe()` itself
   is called from exactly one place, `server.ts:1012`.
3. Native minds never call `observe()` at all (`src/agent/native.ts` decides
   from its own utility function), so shrinking the list cannot starve the
   village.

The one real consumer besides the browser is an **external mind** reading
`/api/observe`. It uses `available` as its menu. Any narrowing should either
keep a full catalogue on `/api/grammar` (it already is: 63 verbs with hints,
`server.ts:993-1000`) or add an `?all=1` escape on `/api/observe`.

**What could decide what to show, using only what already exists:**

| signal | already available | would justify |
|---|---|---|
| `rel.interactions` / `last_interaction_tick` (`db.ts:252-253`) | yes | *Greet* vs *Speak* vs the warmer verbs |
| `messages` between the two (`/api/who.conversation`) | yes | "options born out of the conversation" |
| `nextRung()` per target (`relationships.ts:2365`) | **already drives the board** | the romantic ladder, generalised |
| `socialKnowledge()` filtered by `subject`/`object` = target or their kin (`beliefs.ts:314`) | yes, unfiltered today | *Ask about her husband* · *Hint at what you know ⚠* |
| `rel.dims.trust/affection/fear/rivalry` (`types.ts:301-311`) | yes | when *Accuse* / *Threaten* become offerable |
| `towardYou()` + its `pattern` repetition detector (`perception.ts:116-206`) | yes | *Respond* only when there is something to respond to |
| `kinOf()` (`relationships.ts:950`) + `/api/people` (`people.ts:74-129`) | yes | "her husband" as a nameable subject |

The missing piece is small and structural: `availableActions(world, self)` has
**no target parameter**. The person-bucket verbs would need
`availableActionsToward(world, self, other)`, and `Observation` would need a
per-person affordance list beside `present[]` rather than one flat array. That
is an additive change; `available` can stay as the room-level list.

Note also that `speak` already carries a `text?` and a `register?` param
(`grammar.ts:112`), so *"What do you want to say to her?"* needs **no grammar
change at all** — only a UI that leads with it.

---

## 3. Consequence hints

Every one of the 63 verbs has a `hintKey`, and **every key resolves in both
locales** (checked programmatically against the `en` block at
`i18n/index.ts:13-765`, the `cs` block at `766-1493`, and `BOND_EN`/`BOND_CS`).
So coverage is not the problem. Register is.

### The best — these are already what Jan is asking for

| key | text |
|---|---|
| `act.assault` (`index.ts:287`) | *"Set upon them and take what you need. Four things can come of it and none is promised."* |
| `act.seek_work` (`index.ts:355` / `1096`) | *"Ask for work. They decide, on their own feelings and their own purse."* / *"Rozhodne on — podle svých citů a své peněženky."* |
| `act.flirt` (`bond-strings.ts:78` / `183`) | *"Say something you could take back tomorrow. Both have to want it."* / *"Řekni něco, co jde zítra vzít zpátky. Musí to chtít oba."* |
| `act.tend` (`index.ts:631`) | *"Water and feed the beasts. Skip it and they thin, and then they die."* |
| `act.improve` (`index.ts:369`) | *"…and it pays for itself in what it makes."* |
| `act.dismiss` (`index.ts:696`) | *"Let somebody go. They will not forget it."* |

These are *situations*. Note that all six are the recently written strings —
the bond, livestock and employment layers. The tone Jan wants already exists in
this codebase.

### The worst — these recite the data model

| key | text | what leaks |
|---|---|---|
| `act.threaten` (`index.ts:358` / `1109`) | *"Threaten. Raises fear, destroys affection."* / *"Zvyšuje strach, ničí náklonnost."* | `fear` and `affection` are **two of the seven `REL_DIMS`** (`types.ts:301-311`). This is `−12 reputation` written out in words. |
| `act.give` (`342` / `1093`) | *"Give goods or coin. This creates obligation."* | `obligation` is another `RelDim`. |
| `act.gossip` (`354` / `1105`) | *"Accuracy decays with each retelling."* / *"Přesnost klesá s přeskoky."* | the decay function, not the human act. |
| `act.investigate` (`363` / `1114`) | *"Narrows the uncertainty in your belief."* / *"Zužuje nejistotu tvého přesvědčení."* | the belief-confidence field — and **`investigate` is not even a verb in the grammar**; the string is dead. |
| `act.rest` (`336` / `1087`) | *"Sleep. A day has only four phases."* | the tick. |
| `act.wait` (`335` / `1086`) | *"Stay and observe."* | says nothing at all. |
| `act.speak` (`352` / `1103`) | *"Speak to someone who is here. How you speak matters."* | meta-instruction about the interface. |
| `act.teach` (`362` / `1113`) | *"Pass on knowledge. The receiver keeps it."* | a data transfer. |
| `act.accuse` (`359` / `1110`) | *"Accuse publicly. If it does not hold, it damages you."* | close, but abstract — it never says *what* a public accusation without witnesses does to you. This is the exact string Jan rewrote by hand. |

**Verdict: split, roughly two-thirds mechanical.** The core forty verbs were
written as API documentation and read like it; the twenty newest were written
as prose and read like it. And the hint is only ever surfaced as a `title=`
tooltip (`index.html:2191`, `2314`, `2953`) — on a touch screen it does not
exist, and there is no ⚠ severity channel anywhere.

### Labels, in passing

- `actName.store` and `actName.withdraw` exist in **neither locale nor in
  `window.WORLD_VERBS`** (`public/ui-strings.js:595-640`), so `verbLabel()`
  (`index.html:1447-1452`) falls through to `String(type).replace(/_/g,' ')` —
  a Czech player at the granary reads the English word `store`.
- Czech `actName.*` mixes registers: `promluvit` (an infinitive, "to speak")
  sits beside `políbil(a) ji/ho` (a past participle, "kissed him/her" —
  `bond-strings.ts:151`) and `strávil(a) večer`. A *button* whose label is a
  past tense with a gender bracket in it.

---

## 4. `blocked` / `blockedReasonKey`

**Declared:** `src/core/types.ts:562-570`, on `Observation['available']`.
**Set:** exactly once, `perception.ts:546-547` — a bond rung that is merely
waiting out `bond.block.tooFast`.
**Rendered:** `server.ts:1153-1164`, `availableText` → `blockedReason:
t(locale, a.blockedReasonKey)`; the boolean `blocked` is passed through by the
`...a` spread.
**Consumed by the client:** **one line**, `index.html:2249`:

```js
closed: busy ? busyWhy : (a.blockedReason || gated.gates[a.type] || null),
```

and `closed` immediately becomes `disabled` on the button plus a reason in the
slot where the time-cost would go (`index.html:2311-2316`).

Two consequences worth naming:

1. **`a.blocked` is dead.** Grep across `public/` finds no reader. Only the
   rendered `blockedReason` string is used, and its *truthiness* is the switch.
2. **`openWho()` ignores it entirely.** The person page
   (`index.html:2949-2958`) filters `availableText` by bucket and disables only
   on `busy`. A rung the server has explicitly marked blocked is a live,
   clickable button on the villager's own page — the exact surface where a
   player is most likely to press it.

**Are they the right carrier for a "delicate subject ⚠" warning? No.**
`blockedReason` means *"you cannot do this yet"* and the client's only
behaviour on it is to **disable the control**. Jan's *"Hint at what you know
⚠ — may damage relations, spread a rumour, or start a quarrel"* is the
opposite: an act that is fully available and *dangerous*. Using
`blockedReasonKey` for it would grey out the very button it is warning about.

What is needed is a third field beside `hintKey` and `blockedReasonKey` —
`riskKey` / `weightKey`, or a small `{ severity, key }` — carrying the human
consequence per *situation*, not per verb. The plumbing to render one already
exists (`server.ts:1162` does the key→prose translation), and there is already
a family of per-situation keys being thrown away: `nextRung()` returns
`bond.offer.flirt` / `bond.offer.kiss` etc. (`relationships.ts:2406`,
`bond-strings.ts:63-66`), and `perception.ts:546` discards `reasonKey` for
every rung it actually offers, keeping it only for the refusal.

The client already distinguishes dangerous verbs — `HARM` at
`index.html:1425` styles eight of them red — but that set is a hardcoded list
in the browser, not something the world says.

---

## 5. Player identity and grammatical gender

### 5.1 What the world knows

`characters.gender` is a real column (`db.ts:128`, `'m' | 'f' | 'x'`), chosen
at `/api/join` (`server.ts:819`) alongside `attractedTo` and `age`. So the
world **has always known**.

### 5.2 What the client is told

| endpoint | identity fields | file:line |
|---|---|---|
| `/api/observe` → `me` | `{ nick, mind, nature, office }` — **no gender, no age, no standing** | `server.ts:1056` |
| `/api/observe` → `self` | `coin, needs, inventory, standing, busyUntilTick, busyWith, injuries` | `perception.ts:349-366` |
| `/api/me` (profile) | `gender`, `age`, `office`, `standing`, `nature`, … | `server.ts:2176-2185` |

Measured live: `me: {"nick":"Jan Probe","mind":"human","nature":"warm","office":"none"}`.

The client keeps the profile in `ME` (`index.html:1830`, `3296`) and uses
`ME.gender` in **exactly three places**:

- `index.html:2075` — `aloneHereF` vs `aloneHere` ("Jsi tu sama." / "Jsi tu sám.")
- `index.html:3470` — a feminine caste noun
- `index.html:3807` — a feminine trade noun

That is the whole of gender agreement in the interface, and the mechanism is
**duplicating the key with an `F` suffix** (`public/ui-strings.js:40`, `324`).
It does not scale past three strings, and it is invisible to everything the
*server* renders — which is nearly all of the prose.

### 5.3 What the speech dossier is told

`buildDossier()` (`speech.ts:92-210`) builds:

- `self` — **the speaker's** name, `genderWord(speaker.gender)`, age, office,
  pressing needs (`speech.ts:151-157`). This is the fix that stopped Maya Fenn
  saying *"mám rád"* about herself.
- `aboutThem` — `"About ${listener.name}: you barely know them, you trust
  them…"` (`speech.ts:174-176`). **The listener's full name and the speaker's
  feelings. Nothing else.**
- `memories`, `knows`, `exchange`, `situation`.

The listener's **gender, age, social role, standing, and whether this character
even knows the player's name are never in the prompt.** `grammarNote(locale)`
(`speech.ts:76-80`) tells the model *"use … the listener's [gender] when you
speak to them"* — while never telling it what that gender is. `voice.ts:299-324`
builds the same dossier for spoken acts, with the same hole.

**That is the whole of the bug.** Jan was addressed in the feminine because
`speakBack()` was asked to inflect for a listener it had never been told
anything about, and Czech's default guess is not neutral.

The fix is two lines in the same function that already fixed it for the
speaker — `listener.gender`, `listener.age`, and a "how well do you know them"
phrase from `getRelationship(speaker, listener).dims.familiarity`, which
`buildDossier` **already reads** (`speech.ts:112`, `137-152`) and already turns
into `'you barely know them'` / `'you know them well'` for the *feelings* line.

### 5.4 The `(a)` count

Counted programmatically (`scratchpad/count2.cjs`: bracketed 1–2-letter Czech
suffix immediately after a word character, **inside a string literal only**, so
`durationOf(a)` and `busyLine(o)` are excluded):

```
TOTAL: 234
 176  src\i18n\index.ts
  23  src\i18n\bond-strings.ts
  18  public\ui-strings.js
   8  src\i18n\ui-strings.ts
   4  public\index.html
   2  src\adapter\chronicle.ts
   1  src\i18n\voice-strings.ts
   1  src\metrics\probe.ts
   1  src\seed\village.ts
```

**234 places where a Czech string refuses to commit to a gender.** Nine
distinct suffix shapes: `(a)`, `(á)`, `(la)`, `(o)`, `(y)`, `(i)`, `(ka)`,
`(na)`, `(as)`.

The two Jan named are both here:

- `i18n/index.ts:914` — `'mem.answeredThem': 'Odpověděl(a) jsem {other}.'`
  (English `162`: *"I answered {other}."*). Eleven identical rows in the memory
  panel is a separate defect — the memory carries no *what*, only a verb and a
  name — but the `(a)` is this one.
- `bond-strings.ts:126` — `'ev.rung.flirt': '{actor} a {target} spolu dlouho
  mluví o ničem.'` The English (`21`) is *"make rather a lot of nothing in
  particular"*, which is a compliment; the Czech is *"talk at length about
  nothing"*, which is an insult. A translation defect, not a gender one.

Some of the 234 are in **button labels**, not prose:
`actName.kiss = 'políbil(a) ji/ho'`, `actName.intimacy = 'strávil(a) večer'`
(`bond-strings.ts:151-152`).

### 5.5 What it would take to give i18n a gender

`t()` is `src/i18n/index.ts:1500-1512` — a dictionary lookup plus
`template.replace(/\{(\w+)\}/g, …)` with `Record<string, string | number>`
params. **There is no locale-aware pluralisation, no case, no gender, no
ICU.** Everything is string substitution.

The minimum change that would work:

1. Extend the params type to accept a gender-bearing value —
   `{ name: string, gender: Gender }` — or add a sibling channel,
   `t(locale, key, params, { actorGender, targetGender })`.
2. Teach the template a selector. Two shapes fit the existing dictionary style
   without a parser rewrite: an inline choice `{actor} dal{a|ø} …`, or a
   trailing-suffix marker `odpověděl{~a}` resolved against `actorGender`.
3. Give the **emitters** somewhere to put it. Events already carry
   `textParams` (`engine.ts` passes `{ actor: actor.name, target: to.name }`
   everywhere), so the gender would have to ride along — either as
   `actorGender` in `textParams` at emit time, or resolved at render time by
   `server.ts`'s `render()` looking the character up by id. **The second is
   cheaper and does not require rewriting history**, but it needs the ids in
   `textParams`, and today only the *names* are stored.

That last point is the real cost: ~200 `world.emit()` calls store display names
rather than ids, so a renderer cannot recover the gender after the fact. Any
retrofit either adds `actorId`/`targetId` to `textParams` going forward and
leaves old rows genderless, or adds a per-string `actorGender` at emit time.

### 5.6 "What this NPC calls you"

**No such concept exists anywhere.**

- `Observation['present']` (`perception.ts:224-240`) gives, per person: `id`,
  `name`, `mind`, `office`, `impression`, `bond`, `marks`, `inFight`.
  `impressionKey()` (`relationships.ts:763`) is **how you see them** — there is
  no inverse.
- The dossier addresses the player as `listener.name` — the full registered
  nick, always, from the first second, to a stranger.
- There is nothing resembling a "known / half-known / unknown" flag. The
  narration has `nar.nobodyKnows` (*"nobody here knows who you are yet"*,
  `perception.ts:441-447`) — but it is driven by the **onboarding table**, a
  global one-shot for the first chapter, not per-relationship.

What it would need, in order of cost:

1. **A familiarity → address-form mapping.** `getRelationship(them, me)` already
   holds `dims.familiarity` (0–1) and `interactions`, and `bondBetween()`
   already gives kinship. `familiarity < 0.15` → *"You're not from here, are
   you?"*; introduced → *"Jan…"*; friend (`affection > 0.35`) → *"Honzo"* (a
   Czech vocative diminutive); `dims.affection < −0.3` → *"Zítko."*
2. **The name in the dossier must become conditional.** `speech.ts:174` hands
   the model the full name unconditionally; it would have to hand either the
   name, or *"somebody you do not know"*, plus an explicit "call them X" line.
3. **A Czech vocative.** `Jan → Honzo`, `Zítko → Zítko` — this is morphology,
   not a lookup, and Czech vocative is irregular. The honest options are a
   per-character `addressForms: { formal, familiar, cold }` written at join
   time (three strings the player supplies), or letting the model do it under
   an instruction. The second is cheap and will sometimes be wrong.
4. **A "has been introduced" fact.** Nothing records it today. The nearest
   proxy already in the database is `rel.interactions > 0`, and `speak`'s
   handler already detects it (`engine.ts:3517`, `firstMeeting`) — it just
   writes a memory and throws the fact away.

---

## 6. Free text

**It is an afterthought, and demonstrably so.**

### Where a typed sentence can be entered

There are exactly **two** text inputs in the whole client that carry a player's
own words into the world:

1. **`form()`'s generic fallback**, `index.html:2721`:
   ```js
   return `<input name="${n}" placeholder="${esc(paramLabel(n))}">`;
   ```
   A **single-line `<input>`**, reached only after the player has clicked one of
   the sixteen verbs. For `speak` the form is built from
   `params: [to, text?, register?]` (`grammar.ts:112`), so the free-text box is
   the *middle* control of three, labelled `co řekneš` / `what you say`
   (`ui-strings.js:915`, `924`), visually identical to the `qty` number box next
   to it. It is `optional`, so submitting it empty is legal, and
   `engine.speak` happily writes an empty message (`engine.ts:3488`).
2. **`wireAnswer()`'s "answer in your own words"**, `index.html:2601-2607` — a
   real `<textarea maxLength=400>`, but it only appears on a *`respond`* item in
   the "done to you" stream, and only after clicking a `[data-own]` link.

There is no free-text field anywhere near the person panel, and none on the
main screen. `index.html:1153` and `480` are the *character-creation* textarea
("describe yourself"), not conversation.

### What reaches the model

`server.ts:1409-1424`, inside `/api/act`:

```js
if ((type === 'speak' || type === 'ask_about') && speechConfigured()) {
  const said = type === 'ask_about' ? String(params.subject ?? '') : String(params.text ?? '');
  const heardAs = String(params.register ?? 'plain');
  const reply = await speakBack(buildDossier(world, target, me, locale), said, heardAs, locale);
```

- **Only `speak` and `ask_about`.** The gate also requires
  `target.mind === 'native'`.
- The typed sentence arrives as `They say to you (plain): "…"` — `speech.ts:243`
  — one user turn, appended to a system prompt built from the *speaker's*
  dossier.
- `respond`'s free text (`engine.ts:3542`, `params.text`, capped at 400 chars)
  is written into the event and the memory (`ev.respondedSaying`,
  `index.ts:152`/`904`) and **never sent to any model**. The same is true of
  `promise.what`, `threaten.about`, `accuse.crime`, `teach.subject`,
  `bribe.about`, `gossip.about`, `slaughter.beast`, `found.name`. Nine free-text
  parameters in the grammar; **two** ever reach a mind.

### What comes back

`speakBack()` (`speech.ts:214-278`) returns one or two sentences. `server.ts`
then does something worth noting: the reply is **written into `messages` as a
row from the NPC to the player** (`server.ts:1434-1447`) and emitted as a
`Said` event — so it becomes durable world state, retrievable later via
`/api/who.conversation` and fed back into `buildDossier.exchange`
(`speech.ts:185-198`, last 6 lines within 8 ticks / 2 world days).

**So a conversation memory does exist — it is just two days long, capped at six
lines, and lives only inside the prompt.** It never becomes an affordance, never
surfaces a topic, and never appears in `Observation`.

The client's presentation completes the demotion: the NPC's answer is shown as
a **toast** (`index.html:2770`, `'"' + r.spoken.say + '"'`) — a notification
that leaves on its own — and in the outcome box (`index.html:2754`). The
threaded view of everything ever said between two people is buried on the
villager's sheet under the heading *"Between you"* (`index.html:2959`,
`3000-3001`), below the sixteen buttons.

---

## Summary — 12 lines

1. **Sixteen person-verbs beside one woman is reproducible**, measured with the real `availableActions()`: 13 on turn one at the square, 16 at the brothel with a vacant office, and ~21 achievable — `openWho()` (`index.html:2949`) draws every one.
2. `availableActions` (`perception.ts:455-637`) is a flat pass of `if`s over world state; **eleven social verbs are gated on `others.length > 0` alone** and nothing is gated per-target.
3. **Conversational state barely exists**: `messages` is written and read only by `/api/who` and `buildDossier.exchange` (6 lines / 2 days, prompt-only); no topic, no "we are talking", no per-target belief filter.
4. **One exception, and it is the proof of concept**: `nextRung()` already does context-driven disclosure — shows the next rung only, greys one waiting on the clock (`perception.ts:536-548`). Generalising that pattern is the whole ask.
5. **Narrowing what is shown is safe**: `/api/act` never reads `available`, `observe()` has exactly one caller, and native minds never use it. The only cost is external minds losing their menu — mitigated by `/api/grammar` (63 verbs, already served).
6. `availableActions(world, self)` **has no target parameter**; a per-person affordance list beside `present[]` is the additive change needed.
7. **Hint verdict: split, roughly two-thirds mechanical.** `act.threaten` = *"Raises fear, destroys affection"* names two of the seven `REL_DIMS` verbatim — `−12 reputation` in words. `act.investigate` describes belief-confidence and is a dead string for a verb that does not exist.
8. **The best hints already have Jan's voice** — `act.assault`, `act.seek_work`, `act.flirt`, `act.tend`, `act.dismiss` — all from the newest layers. The tone is in the codebase; the old forty verbs are the problem.
9. `blocked` is **dead** (no reader in `public/`); `blockedReason` has **one** reader (`index.html:2249`) and its only effect is to **disable the button** — so it is the wrong carrier for "delicate subject ⚠", which must stay clickable. `openWho()` ignores it entirely, so blocked rungs are live buttons on the person page.
10. **234 gender-dodge brackets** in string literals (176 in `i18n/index.ts`, 23 in `bond-strings.ts`, 18 in `ui-strings.js`, 8 + 4 + 5 elsewhere), nine suffix shapes; some are *button labels* (`actName.kiss = 'políbil(a) ji/ho'`). `t()` is pure `{param}` substitution — no gender, no plural, no case.
11. **The dossier never learns who the player is**: `buildDossier` gives the model the speaker's gender/age/office (`speech.ts:151-157`) and, for the listener, only a name and the speaker's feelings — while `grammarNote()` instructs it to inflect for a listener's gender it was never told. `/api/observe.me` carries no gender either; the client's three `ME.gender` sites read it from `/api/me`.
12. **"What this NPC calls you" needs four things, three of which already exist**: `getRelationship(them, me).dims.familiarity` + `interactions` (in the DB, unread), `bondBetween` for kinship (exists), a "has been introduced" fact (`engine.ts:3517` detects it and discards it), and Czech vocative forms — the only genuinely new work, best solved as three player-supplied strings at join or handed to the model under instruction.
