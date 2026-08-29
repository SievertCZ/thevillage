# Playability review — "the game as it stands"

*Method: a real playthrough, not a code audit. Own instance (`--port 8795 --pace brisk --dev --locale cs`, fresh db, seed default), character **Havran** (m, 26, warm), played in Czech for 14 world days via the API plus a full read of the client (`public/index.html`). Every claim below was observed live; file/line references are to the current tree.*

*Reviewer's verdict in one line: the simulation is already generating RimWorld-grade drama — a death, a bought election, a love triangle, a famine — and the interface delivers roughly 2 % of it to the player. The retention problem is not missing content; it is an undelivered mail bag.*

What actually happened in my 14 days, engine-side (from the event log):
Pell Ordo — the first man I ever spoke to — died of illness on day 13; his mother Bela Ruskin won the vacant bailiff seat 4 votes to 3 rivals on day 3 and taxed the village 10 % three times; seventeen villagers starved through early winter; the café owner went broke, stole bread, and lost both employees over unpaid wages; Elara Finn and Dov Alder both courted Ona Vell and the triangle resolved into the world's only new bond (`befriended`, tick 38). **I learned every one of these facts from the debug view or the raw database, not from playing.**

---

## (a) Scored rubric

| # | Dimension | 0–5 | Justification |
|---|---|---|---|
| 1 | First five minutes | **3** | Register→body→first meaningful choice in under 3 minutes with zero text walls; Wenna's LLM reply ("…pošlou k mlynáři na severu") teaches by playing — but the first refusal a new player hits is raw English ("The Mill lacks grain.", `reasonKey: null`) with no hint what to do about it. |
| 2 | The return loop | **1** | Come back after 4 phases and the observe shows *yesterday's* events verbatim (my day-2 dawn replayed my day-1 trades); no "while you were away", no daily headline; my own missed wages (`WagesMissed`, targeted at me, tick 44) never reached my channel. |
| 3 | Act→outcome feedback | **3.5** | `youDid` + `reaction` + `shift` is genuinely good ("Pro Wenna Kirk jsi teď někdo blízký." lands); but a successful flirt returns `text: null` (empty toast in the client, `act()` line ~1677), and coin changes with no receipt (tax −2, wage +3, +5 on the road — all silent in narration/events). |
| 4 | Dopamine beats | **2** | The ones that exist land well (see dopamine map); the biggest ones — first kiss, harvest home, bond formed, surviving winter, a death in the village — are unreachable, one-line, private, or absent. |
| 5 | System legibility | **2** | `bond.block.notDrawn` (never, orientation) and `bond.block.notEarned` (not yet) render as equally final Czech sentences — I spent three days courting a dead end; the flirt-consent dance (below) is fully illegible; half the engine refusals bypass i18n. |
| 6 | Social/romance loop | **2** | The rung ladder (`RUNG_RULES`, relationships.ts:1377) is the best-designed system in the game and it is effectively unreachable: a human's own flirt goes to `awaiting_consent` **from the human themself** (engine.ts:1280–1294 — `consentFor` skips natives, so the asker must `respond accept` to their own initiative within 4 ticks, which nothing tells you), and between rungs you must *find* the person again with zero schedule information across 18 places. |
| 7 | Economy loop | **2.5** | Job, trade, seasonal prices, town arbitrage (grain 0.9/coin village → 2.5 in Meridan) all work; but my employer's mill lacked grain ~half of all days and I had to buy his input at the granary and sell it to him at a loss to be allowed to work — and `buyer_broke` days simply delete the job. |
| 8 | World aliveness reaching the player | **1.5** | ~3 000 events in 14 days, most of the drama public (`TaxLevied`, `OfficeTaken`, `DiedOfIllness`, `Quit` over wages) — none surfaced in narration, events, or doneToYou unless it happened in my square metre in my phase. |
| 9 | Czech voice | **2.5** | Nature blurbs, action hints and LLM dialogue have a real voice ("Člověk tu sedí a pije, dokud mu peníze vydrží…"); system strings read like a translation: `odešel/odešla` and `(a)` slash-forms everywhere though gender is known, undeclined names ("s Wenna Kirk"), EN place names inside CS sentences, and raw leaks (below). |
| 10 | Client polish & honesty | **3** | The client is better than the API suggests — HUD says "3 meals in your bag — eat" instead of a number, "Done to you" groups repeats into "he keeps bringing you flowers", answer-stances live on the event itself; but floats leak (`grain: 9.120000000000001`), 0.98 flour cannot be gifted (qty 1 refused), and the why-panel is empty for the events players care about (Quit-over-wages: `causes: []`). |

**Total: 22.5/50.** A world that deserves 40 is being narrated by a clerk.

---

## (b) TOP 10 changes, ranked by retention impact per unit of effort

Each is mapped to data/APIs that **already exist**. Nothing here needs a new simulation system.

1. **"Zatímco jsi byl pryč" — the return capsule.** On `GET /api/observe`, when more than ~2 phases passed since this character's last observe, prepend a digest: top 5 events since then by `salience`, public or witnessed, deaths/elections/taxes/wages/bonds first. All the data is in `events` (salience, visibility, tick) — one SQL query and one client card. This single change converts "nothing happened to me" into "Pell Ordo zemřel, Bela vybrala daň, a Orin ti pořád dluží mzdu" — the exact sentence that makes someone check in tonight. *(Effort: S. Impact: the whole game.)*

2. **Kill the self-consent dance.** In `rungHandler`/`attemptRung`, a human **actor** initiating a rung has consented by definition; `awaiting_consent` should only ever wait on the *asked* party when that party is non-native. Today the ladder — the game's core retention engine — silently stalls at `ev.rung.asked` (which also has **no cs string** and renders as the raw key in the chronicle). One condition in `decideWillingness`/`consentFor` (engine.ts:1280). *(S. Unblocks romance entirely.)*

3. **Route targeted events to their target.** `WagesMissed` (with me as creditor), `TaxLevied` (everyone pays), `DiedOfIllness` (everyone who ever met him — `feelings.met` exists) must appear in `doneToYou`/narration regardless of where I stand. The perception filter (perception.ts) already computes salience; it only needs a "concerns you" bypass. *(S–M. This is where "I was robbed and never knew" lives.)*

4. **Finish the i18n floor.** Concretely observed leaks: `{days}` in `ev.wagesMissed` cs, `{qty}` in withdraw text ("vyzvedl(a) {qty} grain ze The Granary"), `ev.rung.asked` untranslated, engine refusal strings in English with `reasonKey: null` (`not_present`, `no_stock`, `no_input`, `buyer_broke`, "No such character."), untranslated good names spliced into cs sentences ("ptal(a) … na work", "1.2 flour"), `perc.againThisWeek` = "Už {n}. tentokrát od {other} tento týden." (not Czech), `ev.sown` "pytlů ve stoje", "Cena mouka" (i18n.ts:749 needs declension or rephrase "Mouka v {place} teď stojí…"). Every one of these is a felt reminder that this is software. *(S per string.)*

5. **Use the gender you already have.** The engine knows `gender` for every actor; cs strings still render `odešel/odešla`, `vzal(a)`, and — worse — the felt-line for my first wage read "**všimla sis**" to my male character. Pass actor gender into `render()` and fork the cs verb forms once. Declining names is harder; dodging the case ("Wenna Kirk ti odpoví…") is not. *(M. Biggest single Czech-voice win.)*

6. **Make payday a beat and make it truthful.** First wage already has salience 0.75 and a felt line — good — but it never appears in place events/narration, and the hired-at-4.5/paid-3 gap is never explained (skim? proration?). One `firstWage` variant string + show the gap ("Slíbil 4,5. Dal ti 3. Nic k tomu neřekl.") turns bookkeeping into a relationship with your employer — which is exactly what employment.ts already simulates. *(S.)*

7. **Let people be findable.** The single biggest friction in courting was that Wenna/Sera vanished among 18 places with zero affordance. Cheapest honest fix: the person card (`openWho`) shows where *you* last saw them and when ("Naposledy: U kavárny, soumrak dne 11" — client already stores nothing, but `feelings.met` + witnessed `Moved` events exist); `ask_about` a person should answer with their usual haunts (beliefs/claims infra is typed and waiting). *(M. Directly multiplies all social play.)*

8. **A season turn must be an event you attend.** Winter arrived as one mistranslated debug line ("Přišel mráz a 1 pytlů zůstalo v zemi") that never reached a player channel. `FieldsShut`/`FieldsOpen` + granary totals + `theStarving()` are all computed; render a full-width interstitial in the client on the tick the season flips ("Sklizeno 214 pytlů. Sýpka: prázdná. 17 lidí hladoví.") and put `ui.reserveLow` (already written, apparently never shown) into narration. *(M.)*

9. **Stock the mill, or let the job say why it's dead.** An employed player refused with `no_input`/`buyer_broke` on ~half of days has a dead affordance for a job. Either native owners restock their own input (native cognition already trades), or the refusal names the fix ("Mlýn nemá obilí — sýpka ho prodává za 2.") so the player becomes the supply chain *knowingly*. *(M.)*

10. **Put life on the road.** Meridan is 3 phases of standing at the granary reading the granary's narration, then an empty market that trades with nobody present. Transit deserves its own scene key per phase ("Cesta stoupá k hřebeni…"), an arrival line, and a merchant body at the counter; the crime engine's desperate-traveler logic is the obvious encounter hook. *(M–L. Makes travel a story instead of a timer.)*

Honourable mentions: round every displayed quantity to human units (floats leak everywhere; 0.98 flour is un-giftable — `gift` should accept "all of it"); differentiate `notDrawn` (never) from `notEarned` (not yet) in copy; stop replaying stale `heard` speech in the wrong place days later (Orin's insult from the mill resurfaced in the café a day later); "Vstupuješ do světa" fires on every first visit to each place; `whyHappened` works for 45/120 events ("koupil, protože hladoví" is a story!) — surface it inline on the chronicle instead of a separate click-a-corpse panel.

---

## (c) The story test

The story I **can** tell (so the personal layer half-passes):

> Havran přišel za svítání s dvaceti mincemi a bochníkem chleba, a první, co ho ves naučila, bylo, že mlynář tě vezme, ale obilí si musíš nosit sám. Když přišel hlad, rozdal, co měl — a Wenna, která mu první den poradila cestu, se stala "někým blízkým", zatímco jeho flirt se Serou uvízl v rituálu, kterému nikdo nerozumí. Zimu přežil s plnou kapsou a prázdným stolem, obchodoval s městem, kam nikdo jiný nechodí.

The story I **could not** tell — and this is the failure — is the village's: I did not know Pell died, that his mother bought the office that taxed me, that a love triangle broke, or that the granary I stored grain in stood empty in winter. **Missing information, precisely:** deaths of people I'd met, election outcomes, who taxed me and why, my own unpaid wages, and any digest of time I wasn't watching. Every item is already in the `events` table with a salience score. The story exists; the narrator withholds it.

---

## The dopamine map (what rewards exist, and whether they land)

| Moment | Exists? | Lands? |
|---|---|---|
| First conversation (LLM reply with real advice) | yes | **Yes** — the best first-five-minutes moment; protect it |
| First hire | yes | Half — one flat log line, no handshake, no scene |
| First wage | yes (salience 0.75, toast + felt line) | Half — invisible in narration, misgendered felt line, unexplained 3 vs 4.5 |
| Feeding a starving person | yes | **Yes** — "Vezme si to rychle a jí. ‚Dnes jsem neměl(a) nic.'" is the best line in the game; the `(a)` wounds it |
| Comfort → "někdo blízký" shift | yes | **Yes** — the impression ladder is a working intimacy meter; it just hides in hover text |
| First accepted flirt | yes | No — `text: null` on the ask, then "spolu dlouho mluví o ničem" (lovely!) only after an undocumented self-consent |
| First kiss | mechanically yes | Never reached in 14 days by me or any NPC; the ladder's pacing assumes findable people |
| Bond formed | yes (salience 0.9) | No — private visibility, no felt ceremony; happened once in the whole village, to NPCs |
| Caste/office rise | yes (`OfficeTaken`, votes) | No — the election of the woman who taxes me was invisible from the mill |
| Harvest brought in | **no event exists** | Grain trickles in per-shift; the year's climax is a bookkeeping gradient |
| Season turn | yes (`FieldsShut`) | No — one broken-Czech line, debug-view only |
| Surviving winter | no | Nothing marks it; `daysLeft` counts down and then simply stops mattering |
| A death | yes (`DiedOfIllness`, estate flow) | No — no funeral, no mourning, no village word; the epitaph screen ("svět neřekne jak") is for *your* death only |
| Being robbed | yes (crime.ts is superb design) | Untestable — 1 theft in 14 days village-wide; a player may never meet the system |

## Friction audit (filing a form instead of living a life)

- **The grain shuttle**: granary → buy → walk → sell → work, six interactions for one shift, net −1 coin before wages. My job made me its own supplier and never acknowledged it.
- **Consent-to-your-own-flirt** via `respond accept` to a message with empty text. Nobody will ever discover this unaided.
- **Finding anyone**: 18 places × 4 phases, no schedules, no "last seen", `not_present` in English as the reward for guessing wrong.
- **Numbers where feelings should be**: `standing: 0.5`, `intimacy 0.7000000000000004` (the whole village, uniformly, forever — the needs bars are dead affordances as displayed), `grain 9.120000000000001`, "(1.2 flour)", "(3.3 grain)" in every work line.
- **Dead/blocked affordances observed**: `work` at an unstocked mill; `sell` to a broke buyer; `steal` at an empty granary; `gift` of 0.98 flour; `why` on the events that most deserve it; the stream tab connected and said nothing for entire sessions.
- **Stale perception**: heard-speech replays in the wrong place a day later; "Vstupuješ do světa" on every new place; day-old events shown as "now" at dawn.

## Comparators — patterns to steal, mapped to existing systems

| Pattern | Who does it | Map to |
|---|---|---|
| The return ritual: "while you were away, this changed" as the *opening* of every session | Animal Crossing (Isabelle's morning announcement), idle games' offline report | `events` × salience × last-observe tick → digest at top of `/api/observe` (Top-10 #1) |
| Story capsules: the system writes the chapter, names it, and shows the cast | Wildermyth | `why` causal chains + `felt` lines already produce "koupil, protože hladověl"; compose 3-event chains into one rendered paragraph per day in the Chronicle |
| Drama framing: name the arc while it happens ("social fight: X spurned Y") | RimWorld's alerts/art | rung events + `RungRefused` + bonds: "Elara i Dov chodí za Onou" is one JOIN away |
| One guaranteed daily beat at a fixed real time | Wordle, Duolingo, AC's shop hours | the phase clock **is** this — attach one salient headline per phase flip to `/api/stream` and (opt-in) a notification |
| Legible NPC schedules ("bývá ráno na poli") | Stardew Valley | native routines are deterministic already (purposes.ts); expose the *pattern you have witnessed*, belief-style, on the person card |
| Feelings instead of gauges | AC villagers, Wildermyth relationships | the impression ladder + `felt` lines are this — promote them from hover/aside to the primary display and delete the raw needs numbers |
| The town crier / news of the war | Crusader Kings' court events | `WarNews` (warfare.ts:100,193) is wired and **never fired in 14 days** — give the outside world a heartbeat, delivered at the well/square as gossip |

---

## (d) Definition of joy — the checklist the client and API rebuilds should be measured against

Score each yes/no by *playing a fresh character in Czech*, not by reading code:

**The first five minutes**
1. Within 5 minutes of registering, a new player has been *addressed by name* by an inhabitant with something that changes what they do next.
2. The first refusal a new player receives is in their language and names the way forward.
3. No English word appears anywhere in a cs session (place names included, per ADR-0010's own "UI localised" promise).

**Every session**
4. Opening the game after ≥2 phases away shows, before anything else, what happened that concerns me — and it never shows yesterday's events as today's.
5. Every coin that enters or leaves my pocket has a visible sentence attached, at the moment I could first see it.
6. Every act I submit produces visible text — never an empty toast, never a raw key, never `{param}`.
7. No number with a decimal point is ever shown to a player; quantities are things ("dva pytle", "půl bochníku").
8. My character is gendered correctly in every sentence about me, including felt lines.

**The loops**
9. A player who wants to see a specific person again can, with in-world knowledge, predict where and when — and is right most of the time.
10. A player who flirts, and is not refused, always learns what happened and what the next rung wants (time, feeling, or never — distinguished).
11. Working a job never requires secretly becoming its supplier; when work is impossible, the refusal names the cause and someone who can fix it.
12. A season turn is a scene the player attends, with the harvest counted, the granary judged, and the coming hunger named.
13. When somebody I have met dies, marries, takes office, taxes me, or owes me — I am told, in that phase or on my next return, wherever I stand.

**The feeling**
14. After any 3-day stretch, the player can retell their character's story in three Czech sentences *and* the village's in three more, using only what the game showed them.
15. At least once per session, the game says something about *how it felt* ("Připadá ti to jako past nebo jen lhostejná laskavost cizince" is the bar) — and in the right gender and register.
16. Leaving the game, the player knows one concrete thing they want to come back for tonight — because the game named it ("Sera bývá u kavárny za soumraku"; "zítra je výplata"; "sýpka vydrží už jen tři dny").

*The engine already keeps every promise this checklist needs. The work is to stop the world from keeping its diary a secret.*
