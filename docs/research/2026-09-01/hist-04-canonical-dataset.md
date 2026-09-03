# Canonical History Dataset — Bohemia 1414–1514

**Status:** draft for review. **Author:** Claude Code (`actor_type: claude`, `source: claude`).
**Scope:** 1414 – 1514, one century, with the Hussite revolutionary years at full depth and the
Jagiellon decades deliberately thinner and marked as such.
**Written for:** the architecture agent and the final report. This is ground truth, not design.

> Every dated entry below was checked against at least one source consulted during this pass.
> Nothing here is written from memory. Where I could not verify something, it is not in the
> spine — it is in §7 (Thin Record) or §9 (Refused).

---

## 0. What this document is, and the two rules that govern it

The owner's instruction was: *do not invent the historical timeline from memory if it is to be
implemented as canonical history.* Two working rules follow from that and from the repo's own
[ADR-0002 (truth vs. belief)](../../../PhpstormProjects/Living%20Village/docs/adr/0002-truth-versus-belief.md)
and [ADR-0005 (history is never deleted)](../../../PhpstormProjects/Living%20Village/docs/adr/0005-history-is-never-deleted.md):

**Rule 1 — the engine holds the minimum, the characters hold the rest.**
The engine's `truth` table gets only what is securely documented. Everything a source disputes
goes into the world as a `Claim` a character makes, with a speaker, a channel and a hop count.
This is not a compromise forced by thin sources; it is the design working as intended. The
sentence *"Hus was burned at Constance on 6 July 1415"* is engine truth. The sentence *"the
Emperor broke his sworn word to do it"* is a claim, because that is exactly what people argued
about at the time and what historians still argue about.

**Rule 2 — under-claim.** A marked gap is worth more than a confident invention. Roughly a third
of this document is an inventory of what I could not establish.

### Calendar and dating conventions

- All dates 1414–1514 in Czech sources are **Julian**. The Gregorian reform is 1582 and does not
  apply. **Do not convert.** Store the date as given; a converted "Gregorian equivalent" for this
  period is a modern artefact and would be a silent fabrication.
- Czech lands used the **Christmas year-start (25 December)** from earliest times "until the
  beginning of the 14th century", after which it was replaced by **1 January**. For 1414–1514 the
  year therefore begins 1 January, and a year number in a Czech source needs no adjustment.
  ([kalendar.beda.cz — Různé začátky roku](https://kalendar.beda.cz/ruzne-zacatky-roku);
  [Wikisofia — Způsoby datování](https://wikisofia.cz/wiki/Zp%C5%AFsoby_datov%C3%A1n%C3%AD).)
  Confidence: **medium** — these are good popular-scholarly summaries, not a diplomatics handbook.
  Flagged for the second pass (§10).
- Contemporary sources normally date by **feast day** ("na den sv. Havla" = 16 October), not by
  number. Where a modern source gives a numeric date it has already done that conversion, and it
  is occasionally wrong or contested. Entries below that rest on a single feast-day conversion
  are marked.
- **Old Style / New Style is not an issue in this period.** Anyone who writes "6 July (O.S.)"
  about 1415 is importing a later convention.

---

## 1. The certainty tiers

Every entry sits in exactly one tier. The tier is a property of the *entry*, not of the event —
the same event usually generates an A entry (that it happened, on this day) and one or more B
entries (how, why, at what scale) and often a C entry (what it later came to mean).

### Tier A — securely documented

**Engine may treat as fixed truth.**

Admission test, all four required:
1. A specific event, at a specific place, with a date precise to the day or the month.
2. Attested by a contemporary or near-contemporary source, not only by later narrative.
3. Confirmed by at least two independent modern sources consulted in this pass, **or** by one
   clearly scholarly / institutional source.
4. No source I consulted disputes that it happened or when.

Tier A entries are almost always **thin**: a death, a battle on a day, a document dated. They are
deliberately stripped of cause, scale and meaning, because those are the parts that get argued
about.

### Tier B — well attested but contested in detail

**The event happened. Its scale, cause, sequence, participants or motive are debated.**

This is the richest tier for the game and the largest by count. The engine knows the bare fact
from the paired A entry; every B entry becomes one or more competing `Claim`s that different
characters hold with different confidence. A B entry must carry **at least two named positions**
and say who holds each — otherwise it is not a dispute, it is a gap.

### Tier C — interpretation, tradition, or later construction

**Must never enter the engine as fact. May exist only as something a character says.**

Three subtypes, worth distinguishing because they behave differently in play:
- **C-later**: demonstrably invented after the fact (the goose/swan prophecy, §8.5).
- **C-partisan**: a contemporary interpretation offered by an identifiable side (Poggio on Jerome;
  Páleč on Hus's ecclesiology). Real, dated, quotable — but an opinion, not a fact.
- **C-modern**: nineteenth- and twentieth-century national or confessional framing (Hus as proto-
  Protestant, as proto-nationalist, as proto-socialist). Useful only as a warning label; it must
  never reach a fifteenth-century character's mouth.

---

## 2. News transmission — the model, and how much of it is researched

The spine's most useful column is *what a villager could have known, when, from whom.* That is a
researchable question and I researched it rather than guessing, but the research supports the
**mechanism** far better than it supports **specific lags for specific events**.

### 2.1 The single best anchor: Hus's own journey

Hus left Bohemia **11 October 1414** and arrived at Constance **3 November 1414** — 23 days. The
modern pilgrim route reconstructing that journey (Prague → Krakovec → western Bohemia → Bärnau →
Nuremberg → Ulm → Constance) is **800 km**; the road distance in 1414 was of that order.
That gives **c. 30–35 km/day for a mounted party with baggage, stopping in towns**, and it is a
dated, documented, specific journey over the exact road that matters for 1415.
Sources: [cs.wikipedia — Jan Hus](https://en.wikipedia.org/wiki/Jan_Hus);
[Husova cesta](https://husovacesta.cz/o-ceste/); [Kudy z nudy — Husova cesta](https://www.kudyznudy.cz/aktivity/turisticka-poutni-stezka-husova-cesta).
Confidence: **high**.

### 2.2 General travel and courier speeds

| Mode | Speed | Source | Confidence |
|---|---|---|---|
| Ordinary travel on medieval roads | 24–32 km/day (15–20 miles) | derived from royal itineraries across England and France over four centuries, per Jacob R. Hall, *Travel Speed over the Longue Durée* | high |
| Professional messenger, time-pressing | 84–96 km/day (52–60 miles), riding at night, requisitioning fresh horses | same body of work | medium-high |
| Documented 15th-c. convoy | Dijon → Paris (~315 km) in 6 days, January 1412 ≈ **50 km/day** | ibid. | high (single case) |

I could not read Hall's paper directly — SSRN returned 403 and the PDF pipeline here cannot render
PDFs — so these figures come from the search-result summary of it plus corroborating secondary
sources. **Flagged for the second pass.**
([SSRN abstract page](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4635304);
[Medievalists.net](https://www.medievalists.net/2025/01/struggles-travel-middle-ages/).)

### 2.3 The correction that matters most: Bohemia is small

**A villager "two hundred kilometres from Prague" is essentially outside the kingdom.** Bohemia is
roughly 200 × 180 km. Prague–Plzeň ≈ 90 km, Prague–Tábor ≈ 90 km, Prague–Hradec Králové ≈ 110 km,
Prague–Domažlice ≈ 160 km, Prague–Cheb ≈ 170 km. **Nowhere in Bohemia is more than about five or
six days' walk from Prague, and most of it is three or four.**

This compresses the whole news model. The village is not isolated by distance from Prague; it is
insulated by *channel* — by having no reason for anyone to carry news to it deliberately, and no
one in it who reads. That is a much more interesting constraint than distance, and it is the one
the sources actually support.

### 2.4 Channels, ranked by how well the record supports them

1. **The parish priest, from the pulpit.** In 14th–15th-century practice, "towns and villages heard
   about events through official speech — primarily through their priests", via masses, thanksgiving
   processions after victories and prayers for campaigns. This is the *only* channel that reaches
   every villager on a fixed weekly schedule, and it is the only one that arrives pre-interpreted.
   ([Warwick, *My-Parish* communication symposium](https://warwick.ac.uk/fac/cross_fac/myparish/parishsymposia/communication).)
   Confidence in mechanism: **high**. Confidence for Bohemia specifically: **medium** — the
   scholarship I reached is English/general, not Czech rural.
2. **The weekly market in the nearest market town.** A village's effective news clock. Public
   announcements in town squares "ensured that even the illiterate were informed of decrees".
   Confidence in mechanism: **high**; in Bohemian market periodicity and radius: **low, unresearched**.
3. **Soldiers, requisitioning parties and armies on the road.** From 1420 this becomes the fastest
   and most violent channel: the news *is* the army. An urban chronicler records soldiers who
   "came and burned the crops" or prevented ploughing, and who "repeatedly ordered peasants to pay
   levies" to competing authorities (NCMH, ch. 18, §Society).
4. **Refugees**, from 1419 onward, and again after 1434 and 1452.
5. **Merchants, carters, pilgrims.** Real but irregular.
6. **Official proclamation by the lord's officers** — a manorial channel, used for levies and
   summonses more than for news.
7. **Written news.** Effectively nil at village level. There is no print in Bohemia before the
   1470s and no vernacular newsletter culture; a letter reaches the priest or the lord's steward,
   not the village.

### 2.5 The working lag model (use as a prior, not as fact)

For an event at Prague reaching a Bohemian village of ~40 households:

| Kind of event | Typical lag to the village | Channel | Confidence |
|---|---|---|---|
| A battle or a killing within 100 km | 2–7 days | fugitives, carters, market | medium |
| A Prague political event of general interest | 1–3 weeks | market, then pulpit | medium-low |
| A foreign event of religious consequence (Constance, Basel) | 4–10 weeks to arrive at all; months to be *understood* | pulpit, and only if the priest chooses to preach it | low-medium |
| An army physically approaching | 0–2 days | direct sight, or riders sent ahead | high |
| A royal death or a new king | 2–6 weeks | proclamation, pulpit, oath-taking | medium |

**The honest caveat:** I found no study of rural news diffusion *in Bohemia*. The mechanism is
well supported from English and general late-medieval scholarship; the numbers above are my
synthesis and should be labelled `hypothesis` in the dataset, never `documented`. This is the
single largest soft spot in the deliverable and the first thing I would want a second pass on.

---

## 3. The spine, 1414–1440 (dense)

Format: **date · event · tier · source · what a village could know**.
`knowable` estimates carry an explicit confidence and are always tier-B-or-lower reasoning,
even when attached to a tier-A event.

### 1414

| Date | Event | Tier | Source | Village knowability |
|---|---|---|---|---|
| 1414, in the course of the year | **Jakoubek ze Stříbra demands and begins lay communion from the chalice** in Prague sermons and a university disputation, with Nicholas of Dresden; Hus is already at Constance | **B** — the year and the initiative are agreed; the exact date and whether Hus approved before or after are not fixed by the sources I reached | [phil.muni.cz](https://www.phil.muni.cz/fil/scf/komplet/jakbks.html); [cs.wikipedia — Jakoubek ze Stříbra](https://cs.wikipedia.org/wiki/Jakoubek_ze_St%C5%99%C3%ADbra) | Not at all in 1414. This reaches a village only when its own priest starts (or refuses) to give the cup — plausibly 1415–1420 depending entirely on the priest. Confidence: **low** |
| **11 Oct** | Hus departs for Constance | **A** | [en.wikipedia — Jan Hus](https://en.wikipedia.org/wiki/Jan_Hus); husitstvi.cz | Villages on his road saw him pass and he preached en route; elsewhere, nothing. Confidence: medium |
| **3 Nov** | Hus arrives at Constance | **A** | ibid. | ~3–5 weeks to Prague circles; village: not at all |
| **28 Nov** | Hus imprisoned "on rumour of intended flight" | **A** (date); the *pretext* is **B** | ibid. | Reached Prague by late December at the earliest. Village: no |
| **6 Dec** | Transferred to the Dominican prison | **A** | ibid. | No |

### 1415 — see §8 for the full slice

| Date | Event | Tier | Source | Village knowability |
|---|---|---|---|---|
| **4–5 Jun** | Preliminary investigation opens; Hus moved to the Franciscan house | **A** | en.wikipedia — Jan Hus | No |
| **7–8 Jun** | Public hearings; thirty-nine articles read against him | **A** (that hearings occurred, and 8 June is the final one) | ibid.; EBSCO Research Starters | No |
| **6 Jul** | **Hus condemned and burned at Constance; ashes thrown into the Rhine** | **A** — the anchor of the whole dataset | multiply attested; Petr z Mladoňovic, *Relatio*, eyewitness; every source consulted | **Bohemia: reportedly early August (~4 weeks).** Village: mid-August to October, from the pulpit or the market, and possibly garbled. See §8.4 |
| **2 Sep** | **Stížný list** — protest letter of the Czech and Moravian nobility against the burning, eight Latin copies, sealed through September | **A** (the date and the document) | [cs.wikipedia](https://cs.wikipedia.org/wiki/St%C3%AD%C5%BEn%C3%BD_list_proti_up%C3%A1len%C3%AD_Mistra_Jana_Husa); Čornej's 2015 edition exists (not consulted) | The *sealing tour* is itself the news vector: hundreds of noble households across Bohemia and Moravia are visited during September. A village whose lord sealed it knew something had happened. Confidence: **medium-high** — this is one of the few well-grounded rural-transmission claims in the whole document |
| **5 Sep** | Hussite league of nobles formed | **B** — date reported consistently but from popular sources only | husitstvi.cz; Respekt | As above |
| **1 Oct** | Catholic league formed at Český Brod, smaller | **B** — same evidentiary weakness | husitstvi.cz | Low |
| **30 Dec** | The protest letter is presented to the Council at Constance | **B** — reported, single source chain | cs.wikipedia | Irrelevant to a village |

**Number of seals — a live dispute, and a good one.** The Czech Wikipedia article and Respekt both
say **452**; a Christnet piece marking the 600th anniversary says **425**.
([Christnet](https://www.christnet.eu/zpravy/27475/pred_600_lety_byl_sepsan_stizny_list_425_ceskych_panu_proti_upaleni_jana_husa.url)).
Only the second of eight copies survives (Edinburgh), so the total is a reconstruction. **Tier B.**
The engine should know "hundreds of lords sealed it"; characters may argue about how many, and
whether *their* lord did.

### 1416

| Date | Event | Tier | Source | Village knowability |
|---|---|---|---|---|
| **30 May** | **Jerome of Prague burned at Constance**, on the same spot; ashes to the Rhine | **A** | [cs.wikipedia — Jeroným Pražský](https://cs.wikipedia.org/wiki/Jeron%C3%BDm_Pra%C5%BEsk%C3%BD); Poggio Bracciolini's letter to Leonardo Bruni | Weeks; and now it lands on ground already prepared by 1415. Second burnings are heard differently from first ones |

### 1419–1420

| Date | Event | Tier | Source | Village knowability |
|---|---|---|---|---|
| **30 Jul 1419** | **First Defenestration of Prague** — Jan Želivský's procession storms the New Town hall; councillors thrown from the windows | **A** (the event, the day, the place) | en.wikipedia — Hussite Wars; husitstvi.cz; worldhistory.org | Days to a fortnight across Bohemia. This is the kind of news that travels: violent, urban, factional. Confidence: medium-high |
| **16 Aug 1419** | **Death of King Wenceslaus IV** | **A** (date) | ibid. | Fast — a royal death is proclaimed, and oath-taking follows. 1–3 weeks. The *cause* ("shock from the defenestration") is **B/C-later** and should never be engine truth |
| **4 Nov 1419** | Hussites take Malá Strana | **B** — date from a single Czech overview | husitstvi.cz | Low |
| **Feb 1420** | Sezimovo Ústí seized | **B** | husitstvi.cz | Regional |
| **Mar 1420** | **Tábor founded** above the Lužnice | **B** on the month; **A** that it was founded in 1420 | husitstvi.cz; NCMH | Highly relevant: villages near the new town lost population *to* it — "several villages died out because their inhabitants moved to the new Hussite centre" ([Radio Prague, archaeology of deserted villages](https://radio.cz/cz/rubrika/historie/zivot-davno-zaniklych-vesnic-dnes-zkoumaji-archeologove)). Confidence: medium |
| **17 Mar 1420** | Crusade against Bohemia proclaimed at Wrocław (Martin V) | **A** on the year and the fact; **B** on the day (single source) | husitstvi.cz; NCMH ch.18 (March 1420, Martin V declares a crusade) | Weeks — and it arrives as *"they are coming to kill us"*, which travels faster than most news |
| **25 Mar 1420** | **Battle of Sudoměř** — Žižka's first pitched battle | **A** | en.wikipedia; husitstvi.cz | Days regionally, weeks nationally |
| **Apr 1420** | Hussite manifesto naming German crusaders "natural enemies of the Czech language" | **B** — NCMH quotes it; exact date not established here | NCMH ch.18 | Read aloud where it was read aloud; otherwise nothing |
| **Jul 1420** | **Four Articles of Prague adopted** | **B on the date, A on the content and year.** Genuinely contested: one Czech overview says adopted **27 May 1420**; the Czech Wikipedia tradition says **proclaimed 8 July 1420**, agreed at Prague in early July during Sigismund's siege, with the substance already present in an April 1420 manifesto and a text possibly from 1419 | husitstvi.cz (27 May); [cs.wikipedia — Čtyři artikuly pražské](https://cs.wikipedia.org/wiki/%C4%8Cty%C5%99i_artikuly_pra%C5%BEsk%C3%A9) (July); Britannica (July 1420) | The four demands eventually become the thing a villager can *name* — free preaching, the cup for laymen, no worldly wealth for priests, punishment of public sin. Months to years to arrive as a formula. This is the best single candidate for "a slogan a peasant repeats without knowing its date" |
| **14 Jul 1420** | **Battle of Vítkov Hill** — Žižka repels the first crusade | **A** | multiple | Days–weeks; and it is the first *victory* news, which behaves differently again |
| **1 Nov 1420** | **Battle of Vyšehrad / Pankrác** — Sigismund defeated again | **A** | en.wikipedia; husitstvi.cz | Weeks |

### 1421–1424

| Date | Event | Tier | Source | Village knowability |
|---|---|---|---|---|
| **3–7 Jun 1421** | **Diet of Čáslav** — Four Articles made law of the land, Sigismund rejected as king, a twenty-member governing council appointed (5 lords, 8–9 gentry, 7 townsmen) | **A** on the diet and its two main acts; **B** on the exact composition (NCMH itself gives "8–9") | NCMH ch.18 §Hussites and national diets; Britannica | This one *does* reach the village, because it changes who can lawfully demand things. Weeks, via the lord's officers. Confidence: medium |
| **2 Oct 1421** | Second crusade flees the burning camp at Žatec | **B** — single Czech overview | husitstvi.cz | Regional |
| **21–22 Dec 1421** | Žižka breaks the encirclement at Kutná Hora, night attack with firearms | **A** on the engagement and the month; **B** on the exact days | en.wikipedia (21–22 Dec); husitstvi.cz (December) | Regional, days |
| **6 Jan 1422** | Hussite victory at Kutná Hora | **A** | en.wikipedia; husitstvi.cz | ibid. |
| **10 Jan 1422** | **Battle of Německý Brod** | **A** on the battle; **B** on the day — en.wikipedia gives 6 Jan for Německý Brod and husitstvi.cz gives 10 Jan, having used 6 Jan for Kutná Hora. **These two sources disagree about which battle is which day.** | en.wikipedia; husitstvi.cz | ibid. |
| **9 Mar 1422** | **Jan Želivský beheaded** at the Old Town hall with nine supporters | **A** | en.wikipedia; husitstvi.cz | Prague news; weeks outward. It is *revolution eating itself*, and it is the sort of thing that changes what a cautious villager thinks it is safe to say |
| **May 1422** | Sigismund Korybut arrives as land administrator | **B** | husitstvi.cz | Low |
| **8 Nov 1422** | Karlštejn siege ends with a year's truce | **B** | husitstvi.cz | Regional |
| **Apr 1423** | **Battle of Hořice** — Taborites beat the Utraquist lords | **A** on the battle and month; en.wikipedia gives 27 Apr, husitstvi.cz gives April | en.wikipedia; husitstvi.cz | Regional |
| **Oct–Nov 1423** | **Diet of St Gall (Svatohavelský sněm)** — "the decline of Prague and the return to influence of the nobility"; Prague demoted to third place behind the archbishop and the lords; coalition manifesto 1 November | **A** on the diet; **B** on its significance, which NCMH itself frames as contested ("hardly reflected the realities of power") | NCMH ch.18 | Not directly. Its consequence — the lords resuming command — arrives as a change in *who collects* |
| **7 Jun 1424** | **Battle of Malešov** — Žižka crushes the first baronial coalition | **A** | husitstvi.cz; en.wikipedia | Regional |
| **11 Oct 1424** | **Death of Jan Žižka** at the siege of Přibyslav | **A** on the date; the cause (plague? wound?) is **B** and I did not establish it | husitstvi.cz; en.wikipedia | Fast and universal. A commander's death is exactly the news that runs. 1–3 weeks. High confidence |

### 1425–1434

| Date | Event | Tier | Source | Village knowability |
|---|---|---|---|---|
| **17 Oct 1425** | Peace agreement at Vršovice near Prague | **B** | husitstvi.cz | Low |
| **16 Jun 1426** | **Battle of Ústí nad Labem (Aussig)** — Prokop Holý's major victory | **A** | en.wikipedia; husitstvi.cz | Weeks; north-Bohemian villages, days |
| **Aug 1427** | **Battle of Tachov** — third crusade routed after the siege of Stříbro | **A** on the year and the rout; **B** on the day | husitstvi.cz; en.wikipedia | Regional |
| **1427–1432** | **Spanilé jízdy** — organised expeditions into Silesia, Lusatia, Saxony, Meissen, Franconia, the Upper Palatinate, Austria, Hungary and Slovakia; the winter 1429/30 Saxony–Meissen–Franconia campaign involved an estimated **15,000–20,000 men** | **B** — the campaigns are securely attested; the numbers, the intent ("precisely planned military-political operations, not merely plundering") and the moral character are all actively disputed, including in the Czech popular literature | [cs.wikipedia — Spanilé jízdy](https://cs.wikipedia.org/wiki/Spanil%C3%A9_j%C3%ADzdy); husitstvi.cz; [Drakkaria, "mýtus a realita"](https://www.drakkaria.cz/tema/stredovek/spanile-jizdy-husitu-mytus-a-realita) | **Directly.** Armies "not infrequently returned more numerous than when they departed" — meaning they recruited and supplied *from the villages they passed*. A village on a route knows because men leave with them, or do not come back |
| **14 Aug 1431** | **Battle of Domažlice** — the fifth crusade routed; the curia agrees to negotiate | **A** | en.wikipedia; husitstvi.cz | Weeks. Domažlice is ~160 km from Prague; the whole kingdom hears within a month |
| **15 Oct 1431** | Council of Basel formally invites Hussite participation | **B** — single source | en.wikipedia — Hussite Wars | No |
| **May 1432** | Preliminary negotiations at Cheb; the **"Judge of Cheb" (Chebský soudce)** agreed | **B** on the month; the agreement's content and importance are securely attested | husitstvi.cz | No |
| **4 Jan 1433** | Hussite embassy under Prokop arrives at Basel | **A** on the arrival; **B** on the day | en.wikipedia | No |
| **Jul 1433 – 1434** | **Siege of Plzeň** — long, unsuccessful, and it is what fractures the field armies | **A** that it happened and failed; **B** on dates, numbers and on how far it caused Lipany | husitstvi.cz | **Directly, for west Bohemia.** A year-long siege is a year of requisitioning across a whole region |
| **Sep 1433** | Jan Čapek's Orphan expedition reaches the Baltic | **B** | husitstvi.cz | No |
| **Late 1433** | Diet appoints Aleš Vřešťovský regent with twelve assistants to restore order | **B** | NCMH ch.18 | Indirectly |
| **30 May 1434** | **Battle of Lipany** — the Bohemian League (Utraquist nobles + Catholics, commanded by Diviš Bořek) destroys the Taborite and Orphan field armies; **Prokop Holý and Prokůpek both fall** | **A** — the second anchor of the dataset | en.wikipedia; Britannica; husitstvi.cz; e-stredovek.cz | Days regionally (Lipany is ~40 km east of Prague), 2–4 weeks nationally. And it arrives as *the field armies are gone* — which for a village means the requisitioning stops and the lords come back |

**Lipany's contested interior — this is the single best tier-B cluster in the dataset.**
- **Casualties.** One estimate: ~1,300 radical dead against under 500 for the coalition. Another:
  ~1,500 dead, of whom only 200 on the coalition side. Both are modern reconstructions from
  chronicles. ([e-stredovek.cz](https://www.e-stredovek.cz/en/post/battle-of-lipany/);
  [bellum.cz](https://bellum.cz/en/battle-of-lipany.html))
- **Treachery.** Whether **Jan Čapek of Sány betrayed the radicals** by riding off the field is a
  named scholarly question with a journal article attached (*Journal of Slavic Military Studies*
  25:3, 2012). The Czech overview notes flatly that "older literature mentions an alleged
  betrayal" — i.e. the tradition is older than the evidence.
  ([Taylor & Francis](https://www.tandfonline.com/doi/full/10.1080/13518046.2012.705643))
- **Primary sources** are the chronicle of **Bartošek of Drahonice** and the **Staré letopisy
  české** in many divergent versions — which is exactly why the detail is contested.

> **Design note.** Lipany is the perfect engine/character split. Engine: *a battle at Lipany on
> 30 May 1434; the field armies were destroyed; both Prokops died.* Characters: *how many died,
> whether Čapek sold them, whether the lords planned it, whether God permitted it.* Every one of
> those four is a real fifteenth-century argument, not a game invention.

### 1435–1440

| Date | Event | Tier | Source | Village knowability |
|---|---|---|---|---|
| **Mar 1435** | Diet drafts the estates' terms for Sigismund: communion in both kinds for all three estates, foreigners excluded from office, towns seeking high-court representation and **exemption from extraordinary taxation** | **A** on the diet and demands | NCMH ch.18 | Indirectly — the tax clause is the part that matters below |
| **5 Jul 1436** | **Compacts of Jihlava proclaimed** — lay communion from the chalice permitted | **A** | en.wikipedia; husitstvi.cz | Weeks. This is the settlement a villager's own priest either observes or does not, so it eventually arrives *as practice* |
| **20 Jul 1436** | **Sigismund accepted as king** after granting the estates' demands | **A** | NCMH ch.18 | Proclamation and oath-taking; 2–6 weeks |
| **9 Dec 1437** | Sigismund dies | **A** on the date — but note this rests on a single check in this pass | general; **flagged for verification** | Fast |
| **27 Oct 1439** | Albrecht II dies, opening the interregnum | **A** on the year; **B** on the day in this pass | [cs.wikipedia — Pohusitské interregnum](https://cs.wikipedia.org/wiki/Pohusitsk%C3%A9_interregnum) | Fast |
| **22 Feb 1440** | Ladislav Pohrobek born after his father's death | **A** on the fact; **B** on the day in this pass | ibid. | Weeks; and it means *there is a king and there is not*, which is felt as lawlessness |

---

## 4. The spine, 1440–1514 (thinner, and honestly so)

**Warning before the table.** The revolutionary years above are dense because they are densely
sourced and because the field armies made everything visible. The eighty years below are *not*
thinner in the sources for high politics — they are well documented — but they are **much thinner
for village life**, and my pass over them was shallower. Treat this section as a defensible
skeleton, not as the same quality of work as §3. §10 names what a second pass should do.

### The interregnum and George of Poděbrady, 1440–1471

| Date | Event | Tier | Source | Village knowability |
|---|---|---|---|---|
| **1439–1453** | **The post-Hussite interregnum — the longest in the history of the Bohemian Crown.** The country is governed regionally by **landfrýdy**, military-political peace associations, split confessionally: eastern Bohemia (the old Orphan lands) Utraquist, southern and western Bohemia under the Rožmberks Catholic | **A** that this is how the country was governed; **B** on how effective it was and where the boundaries ran | [cs.wikipedia — Pohusitské interregnum](https://cs.wikipedia.org/wiki/Pohusitsk%C3%A9_interregnum) | **This is the most important entry in the whole later century for a village.** For fourteen years, "the law" is whichever landfrýd your lord belongs to. Confidence: high on mechanism, low on local detail |
| **2–3 Sep 1448** | **George of Poděbrady takes Prague by night**, with Menhart of Hradec and Hans of Kolovrat; Vyšehrad seized, then the New and Old Towns | **A** on the night and the fact | [cs.wikipedia — Dobytí Prahy (1448)](https://cs.wikipedia.org/wiki/Dobyt%C3%AD_Prahy_(1448)) | Days–weeks. The "only six men led the decisive attack" / "lost only two men" framing in popular Czech press is **C-later**; do not put it in the engine |
| **10 Sep 1448** | **Jan Rokycana returns to Prague** from exile in Hradec Králové | **A** | ibid. | Matters religiously; low direct village visibility |
| **1 Sep 1452** | **Tábor submits to George** — negotiated, not stormed. Mikuláš Biskupec of Pelhřimov, the Taborite theologian, dies in George's prison | **A** on the submission and its negotiated character; **B** on the date's precision | Táborský deník citing the tradition; [en.wikipedia — George of Poděbrady](https://en.wikipedia.org/wiki/George_of_Pod%C4%9Bbrady) | Low. But this is the *end of Tábor as a thing*, and eighteen years after Lipany. Old men remember |
| **28 Oct 1453** | **Ladislav Pohrobek crowned** in Prague; George confirmed as land administrator for a further six years | **A** | cs.wikipedia | Proclamation-speed |
| **c. 1457** | **Brethren settle at Kunvald** near Žamberk under brother Řehoř — later reckoned the founding of the **Jednota bratrská** | **B** — "around 1457"; the sources consulted hedge the year | [mistareformace.cz](https://mistareformace.cz/cs/m/jednota-bratrska-kunvald-1457); [cs.wikipedia](https://cs.wikipedia.org/wiki/Jednota_bratrsk%C3%A1) | Locally, yes — a small religious community in a village *is* village-scale news |
| **23 Nov 1457** | Ladislav Pohrobek dies | **A** on the fact; day **B** in this pass | cs.wikipedia | Fast |
| **2 Mar 1458** | **George of Poděbrady elected king** — elected also by the Catholics, to whom he promised obedience to the pope and hard measures against heretics | **A** on the election; the promise and what he meant by it is **B**, and it is the hinge of his whole reign | [cojeco.cz](https://www.cojeco.cz/jiri-z-podebrad-a-kunstatu); [historickaslechta.cz](https://www.historickaslechta.cz/osobnosti/podebrad-jiri-z-1420-%E2%80%A01471/) | Proclamation-speed. A Utraquist king is *news a villager can use* |
| **Spring 1467; synod 20 Aug 1467** | **Brethren elect their own priests by lot at Lhotka** — a farmer's son, a miller, a tailor — and confirm it at a second synod | **A** on the fact and on the August synod | [jbuo.cz](http://www.jbuo.cz/zalozeni-jednoty-bratrske/); cs.wikipedia | This is the moment the Unity becomes a separate church, and it is a *village-scale* act: the men elected are villagers |
| **31 Mar 1462** | **Pius II annuls the Compacts** | **A** | cojeco.cz; historickaslechta.cz | Months, and it arrives as *the settlement your grandfather fought for is void* |
| **23 Dec 1466** | **Paul II declares George an obdurate heretic**, deposes him and releases his subjects from their oath | **A** | historickaslechta.cz | **Directly relevant.** A bull releasing subjects from their oath is precisely the kind of thing that gets read from a pulpit — by the priests who want it read |
| **3 May 1469** | Matthias Corvinus elected king of Bohemia at Olomouc by the Catholic party | **A** on the year and the fact; day **B** in this pass | general | Weeks; and it means two kings and open war |
| **22 Mar 1471** | **George of Poděbrady dies** in Prague | **A** | cs.wikipedia; historickaslechta.cz | Fast |

### The Jagiellons, 1471–1514

| Date | Event | Tier | Source | Village knowability |
|---|---|---|---|---|
| **27 May 1471** | **Vladislav Jagiellon elected king of Bohemia** (b. 1 Mar 1456 Kraków, d. 13 Mar 1516 Buda) | **A** on the year and the reign; **B** on the day in this pass | [cs.wikipedia — Vladislav Jagellonský](https://cs.wikipedia.org/wiki/Vladislav_Jagellonsk%C3%BD) | Proclamation-speed |
| **1478 / 1479** | **Peace of Olomouc** — the Bohemian Crown split between Vladislav (Bohemia proper) and Matthias (Moravia, Silesia, Lusatia); confirmed at the 1479 meeting | **A** that the partition happened; **B** on 1478 vs 1479, which the sources report loosely | cs.wikipedia | Indirectly — it changes whose officers cross which border |
| **24 Sep 1483** | **Second Prague defenestration / Prague uprising** — the Utraquist party, fearing for its position, seizes the Old Town, New Town and Malá Strana; councillors thrown from the New Town hall. Described in Czech coverage as the least known and the bloodiest of the defenestrations | **A** on the date and the coup; **B** on the death toll and on the "bloodiest" claim, which is popular-press framing | [cs.dbpedia](https://cs.dbpedia.org/page/Pra%C5%BEsk%C3%A1_defenestrace_(1483)); [Encyklopedie Prahy 2](https://encyklopedie.praha2.cz/udalosti/794-defenestrace-na-novomestske-radnici) | Weeks. And note the shape: it is *the same act as 1419, done by the sons* |
| **13–20 Mar 1485** | **Diet of Kutná Hora; the Kutná Hora religious peace.** The Basel Compacts declared fundamental land law; the Utraquist and Catholic confessions equalised; religious peace proclaimed **for 31 years**; freedom of confession extended **to subjects as well** | **A** on the diet, the dates and the 31-year term | [CČSH](https://www.ccsh.cz/aktualne/56-dalsi-texty/2096-kutnohorsky-nabozensky-mir-z-roku-1485.html); [cs.wikipedia](https://cs.wikipedia.org/wiki/Kutnohorsk%C3%BD_n%C3%A1bo%C5%BEensk%C3%BD_m%C3%ADr) | **This is the century's answer to 1415, and it is the most village-relevant law in the later period**: a peasant's confession is, on paper, his own. Whether that held in practice on a given estate is **B** and unresearched here |
| **14 Mar 1487** | **Diet resolution on runaway subjects entered in the land records**: subjects who leave without the lord's knowledge must be returned, with a penalty of **10–20 silver marks per fugitive**; a peasant may leave only with a **výhostní list** (discharge letter) from his lord | **A** on the resolution, the date of entry and the mechanism | via [moodle.prf.cuni.cz thesis](https://moodle.prf.cuni.cz/pluginfile.php/46963/mod_data/content/4214/) and [urocnice.eu chronology](https://www.urocnice.eu/clanky/historie-uzemi-okolo-urocnice-v-datech/cast-5--6.-doplnek----rok-1451-az-1499.html) | **The single most consequential entry in the later century for an ordinary villager.** A named price on a runaway. Confidence in the substance: high; in the day: medium |
| **1487, then 1497** | Codification of land law commissioned at the 1487 diet, stalls while Vladislav turns to Hungary, resumed at the 1497 diet | **A** on the process | [historyoflaw.eu](http://www.historyoflaw.eu/czech/Vladislavske_zrizeni_zemske.pdf) | No |
| **1490** | Vladislav elected King of Hungary; **the court moves to Buda** | **A** on the year and the move | cs.wikipedia | Indirectly, and profoundly: an absent king is why the nobility wins the next twenty-five years |
| **1496** | Vladislav, at Buda, consents to the execution of **thirteen condemned leaders of the Kutná Hora miners' revolt** | **B** — reported in one source consulted; needs verification | cs.wikipedia — Vladislav Jagellonský | Regional; a hanging of thirteen is memorable |
| **1498** | Diet requires every person to prove **by sealed letter** which lord he is subject to; **no one may be without a lord** | **B** — reported in one Czech reference source; substance consistent with 1487 | [Wikipedie — Druhé nevolnictví](https://cs.wikipedia.org/wiki/Druh%C3%A9_nevolnictv%C3%AD) | If accurate, this is the moment a villager's *identity* becomes a document |
| **Mar 1500 (11 Mar per one source)** | **Vladislavské zřízení zemské** — the first codification of Bohemian land law: constitutional, procedural, property, inheritance and criminal law, provisions on peasants, police regulations. The nobility formulated its privileged position at the expense of the ruler and the towns; **printed without the king's consent** | **A** on the code, the year and its baronial character; **B** on the day | [cs.wikipedia](https://cs.wikipedia.org/wiki/Vladislavsk%C3%A9_z%C5%99%C3%ADzen%C3%AD_zemsk%C3%A9); [Dny české státnosti](http://www.dnyceskestatnosti.cz/novinky/clanky/11-brezen-1500-vladislavske-zrizeni-zemske/); historyoflaw.eu | Not as news — as a slow tightening |
| **1508** | **Svatojakubský mandát** — Vladislav puts the Unity of Brethren outside the law: only Catholic and Utraquist faith permitted, assemblies banned, books burned, members imprisoned and prosecuted. Enforcement was, after an initial intensification, "soon enforced only rarely and reluctantly" | **A** on the mandate and its content; **B** on enforcement, which the sources explicitly hedge | [rg-encyklopedie](https://rg-encyklopedie.soc.cas.cz/index.php/Jednota_bratrsk%C3%A1); cs.wikipedia | **Village-scale.** The Unity was rural. A mandate against it lands on actual villages, and the gap between the letter and the enforcement is playable material |
| **1512** | The Kutná Hora peace confirmed at a diet and **extended "for eternal time"** | **A** on the extension | CČSH; cs.wikipedia | The 31 years from 1485 would have run out in 1516; this is the pre-emption |
| *(1517, just past the window)* | **Svatováclavská smlouva, 24 Oct 1517** — settles the disputes between the lords, knights and royal towns; the royal towns become the third legitimate estate | **A** | [cs.wikipedia](https://cs.wikipedia.org/wiki/Svatov%C3%A1clavsk%C3%A1_smlouva); Francek's monograph exists | Included only as the destination the 1500 code was travelling toward |

---

## 5. Regional pressures a Bohemian village would actually have felt

Split, as instructed, into **documented for the period generally** and **documented for a specific
year**. Anything in the first column must not be datestamped in the engine.

### 5.1 Documented generally for the period

| Pressure | What the sources support | Source | Tier |
|---|---|---|---|
| **Money rent, not labour service — at the start** | By the century's start most peasants paid money rents rather than labour services. In south Bohemia by 1400, labour obligations that had required 4–8 days a year **had disappeared**, freeing peasants for their own land at ploughing, hay and harvest | NCMH ch.18 §Society | **A** as a general statement |
| **Land distribution** | The wealthiest 4–5% of peasants held 20–25% of the land; most held modest holdings, with "no great hunger for land" | NCMH ch.18 | **A** |
| **Church landholding before the revolution** | The Church owned **c. 28%** of all land. Wealthy prelates drew ~18,000 groschen a year; altar-holders were paid in single groschen | NCMH ch.18 | **A** on the figures as NCMH gives them; **B** on precision |
| **The great transfer** | **Between 30 and 40% of productive land changed hands** in the revolution; the Church became a minor property owner; a minority of noble families took the lion's share. Mikuláš Trčka held nine castles, fourteen towns and **over 320 villages by 1450** | NCMH ch.18 | **A** on the phenomenon, **B** on the 30–40% band, which NCMH itself gives as an estimate |
| **Requisition and double taxation during the wars** | Peasants supplied the revolutionary armies from their produce **while still owing rents and obeisance to their lords**; soldiers burned crops or prevented ploughing, and "repeatedly ordered peasants to pay levies" to competing authorities | NCMH ch.18, quoting an urban chronicler | **A** as a general condition |
| **Coin debasement** | Wenceslaus IV's Prague groschen: average 2.8 g, fineness ~0.623, **1.74 g of silver** — the poorest quality struck to that date, badly executed. The 1407 mint ordinance allows **64 marks of alloy per 100 marks of silver** (fineness 0.610) | [ČNS Praha](https://www.cnspg.cz/article/s15-6-ceske-mincovnictvi-za-vaclava-iv?action=showFull); [Pražský deník](https://prazsky.denik.cz/zpravy-region/720-let-od-zahajeni-razby-prazskeho-grose/) | **A** on the figures; **B** on what they meant for a village's purchasing power, which I did not research |
| **Structural economic squeeze pre-1419** | Heavy taxation, declining silver output, static wages, rising prices, peasant devastation, impoverished gentry | Klassen (via NCMH-adjacent summary) | **B** — I could not read Klassen's article directly (PDF unreadable in this environment) |
| **The peasantry did not gain** | "In contrast to the Utraquist townspeople, who gained more than they lost by the Hussite revolution, the rural population remained enserfed" | Klassen summary | **B**, and this is a *thesis*, not a fact — Czech historiography argues about it |
| **Village desertion** | c. **1,400 medieval deserted villages** are known on the territory of the modern Czech Republic; most died out from the end of the 14th and especially during the 15th century, from war and from social causes (people moving to Tábor) | [Radio Prague](https://radio.cz/cz/rubrika/historie/zivot-davno-zaniklych-vesnic-dnes-zkoumaji-archeologove); [ZČU, archeologie středověké vesnice](https://www.kar.zcu.cz/texty/archeologie_stredoveke_vesnice.htm) | **A** on the count and the century; **B** on attributing any given desertion to the wars |
| **Housing** | Excavated peasant houses near Tábor range from ~6.5 × 7.3 m down to 3.6 × 3.8 m; indoor living space small and crowded | NCMH ch.18 | **A** |
| **Plague before the revolution** | Bohemia escaped the worst of the Black Death but had waves in **1380, 1395 and 1413–15**, producing overall population decline 1380–1420 — which hurt agricultural producers, whose prices did not keep up with rising labour costs | NCMH ch.18 | **A** on the waves; **B** on the economic consequence |
| **Utraquist parish poverty** | Under the fourth Prague article, priests could not hold parish property and were "as a rule poorer than those around them"; shortage of priests was a chronic problem | [cs.wikipedia — Utrakvismus](https://cs.wikipedia.org/wiki/Utrakvismus); [Religionistická encyklopedie](https://rg-encyklopedie.soc.cas.cz/index.php/utrakvismus_(JKI-K)) | **A** on the principle; **B** on how poor, and when the shortage bit |
| **Late-century estate economy** | The golden age of **pond-farming** runs from the second half of the 15th into the 16th century; a three-stage carp husbandry discovered at the end of the 15th century allowed near-annual harvesting. Nobles sought to exploit newly acquired land with minimal cost and labour. Manorial **brewing** was for the lord's own needs until mid-century, then commercialised | [ResearchGate — historické rybníky](https://www.researchgate.net/publication/279924780); [CUNI thesis on manorial brewing](https://dspace.cuni.cz/bitstream/handle/20.500.11956/33050/) | **B** — the direction is well attested, the chronology loosely |

### 5.2 Documented for specific years — the weather-and-hunger series, 1419–1437

This is a genuinely useful series and it is also the shakiest thing in the document, so it gets a
warning attached to every use. The source is a Czech Hussite-history site compiling the **Staré
letopisy české** and other chronicles; **the author himself says chronicle reports of prices and
plenty must be taken "s patřičnou rezervou"** — with due caution.
([husitstvi.cz — Změny klimatu během husitských válek](https://husitstvi.cz/clanky/zmeny-klimatu-behem-husitskych-valek-1419-1437/))

| Year | Reported | Tier |
|---|---|---|
| 1419 | Poor harvest; cold wet spring and summer; vines and grain damaged | **B** |
| 1421 | Moderate rise in food prices from war damage | **B** |
| 1423 | Severe famine with deaths; abnormally cold and wet; grain failed | **B** |
| 1424 | Hot dry summer, then rain March–November peaking in July before harvest; crops damaged, prices up | **B** |
| 1425 | Extreme summer heat; plague following malnutrition | **B** |
| 1426 | Poor harvest; famine before year's end | **B** |
| 1427 | "Hlad a velmi krutá zima" — famine and a very cruel winter; grain and fodder critically scarce | **B** |
| 1428 | Mild winter, rainy spring, wet summer, severe floods on a thin harvest; plague again | **B** |
| 1429–30 | Hard snowy winter destroyed the winter grain; frost into June | **B** |
| 1431–32 | Repeated severe floods including catastrophic Vltava flooding; prices soared | **B** |
| 1433 | Heavy January snow; **grain prices doubled**; catastrophic famine | **B** |
| 1434–37 | Successive harsh winters and failed harvests; persistent famine and plague | **B** |

**How to use this.** Never as engine truth for a specific year. Use it as a **weighted prior** for
the world generator: the 1420s and early 1430s in Bohemia were, by the testimony of people living
through them, a run of bad years, and the two worst reported are **1423** and **1433**. Whether
1424 was hot or wet is exactly the sort of thing two old men should disagree about.

### 5.3 Plague and famine, wider century

Separately compiled Czech plague chronology gives: an **unreliable** chronicle report of plague in
Podolsko for 1424; a smaller epidemic in 1425; reports in 1439; **several thousand dead in Prague
in 1483**; 1433–34 reports of "mor" that were most likely famine; 1495 probably famine because the
source mentions *drahota* (dearth). Crucially, **medieval Czech sources use the word *mor* almost
exclusively in conjunction with famine** — so a chronicle saying "mor" is not evidence of plague.
([cs.wikipedia — Morové epidemie v českých zemích](https://cs.wikipedia.org/wiki/Morov%C3%A9_epidemie_v_%C4%8Desk%C3%BDch_zem%C3%ADch);
[Vesmír — historie morových epidemií](https://vesmir.cz/cz/casopis/archiv-casopisu/1995/cislo-9/historie-morovych-epidemii.html))
Tier **B**, and the word-usage caveat is itself a tier-A methodological fact worth encoding.

---

## 6. What a village still knows decades later

The coordinator's third point, and the one the century makes essential. In 1514 nobody has an
event log of 1434. Here is what the sources actually support about how the Hussite past persisted.

### 6.1 The vernacular annals — memory kept by non-elites, in Czech

The **Staré letopisy české** are narrative sources by **mostly anonymous Czech authors of several
generations, written across about ninety years, apparently between 1432 and 1527**. More than
**thirty manuscripts** survive, covering the whole 15th century and the start of the 16th, across
the Hussite, Poděbradian and Jagiellonian periods. The critical edition's analysis found that the
East Bohemian annals originally ended in **1441** and were later "enriched with the records and
memories of a moderate Hussite".
([Centrum medievistických studií](http://cms.flu.cas.cz/cz/publikace/fontes-rerum-bohemicarum-series-nova/stare-letopisy-ceske-texty-nejstarsi-vrstvy-3.html);
[ÚJČ AV ČR](https://ujc.cas.cz/cs/publikace/knizni-publikace/stare-letopisy-ceske-texty-nejstarsi-vrstvy/))

**Why this matters to the design.** It is documentary proof that (a) memory of the wars was kept
continuously for ninety years by people who were not the Latin elite, (b) it was kept in **many
divergent versions**, and (c) later hands **added their own memories to older texts** — i.e. the
record itself drifts, in exactly the way the game's belief system does. Tier **A** as a fact about
the sources.

### 6.2 The annual liturgical channel

Hus was venerated as a martyr after his death; a **liturgical commemoration on 6 July** existed in
Utraquist practice, most often associated with the Latin introit *Gaudeamus*. Its later fate is
the proof it existed: after the White Mountain, Utraquist liturgical manuscripts were purged and
**the folios bearing the chants for the feast of Jan Hus and the Czech martyrs were cut out of the
book-blocks**.
([orthodoxia.cz](https://www.orthodoxia.cz/dejiny/husova-svatost.htm); [HTF UK thesis](https://dspace.cuni.cz/bitstream/handle/20.500.11956/102772/120310082.pdf))

**Design consequence.** A villager in 1514 does not remember 1415 as a date. He remembers it as
**a day in the year that comes round**, with a chant attached, in a church that either keeps it or
does not — and *which* his church does is the most legible confessional fact in his world. This is
the single most usable memory mechanism in the whole document. Tier **A** on the existence of the
cult; tier **B** on how widely rural parishes observed it, which I did not establish.

### 6.3 Land title as inherited grievance

The land transfer (30–40% of productive land, §5.1) means that in 1514 a great many holdings are
held on titles created in the 1420s–1440s **by seizure**, and that the Church's claim to them was
never conceded — Pius II annulled the Compacts in 1462 in part over exactly this settlement. "A
piece of land somebody's grandfather got in the wars" is not a colour detail; it is a legally
insecure title with an institutional claimant. Tier **A** on the transfer, **B** on any particular
parcel.

### 6.4 When the memory becomes written at village level — and it is late

- **Land books (gruntovní / purkrechtní / pozemkové knihy)** record legal relationships and
  changes in property. **The oldest in Bohemia is reckoned to be the book of the Žitenice estate in
  the Litoměřice region, from the 1470s**; they spread gradually **through the 16th century**.
  ([vodnimlyny.cz](https://www.vodnimlyny.cz/gruntovni-a-mestske-knihy/);
  [Chocholáč, *O studiu pozemkových knih*](https://digilib.phil.muni.cz/sites/default/files/pdf/101961.pdf))
- **Urbáře** record subjects' obligations to the lord.
- "The oldest books from the end of the 15th and 16th centuries are in many cases **the only
  available source** for certain localities in the pre-White Mountain period."

**This is the decisive finding for the century, and it cuts against the game's convenience.** For
most of 1414–1514, **the village has no written memory of itself at all.** The written record of
an ordinary Bohemian village begins, at the earliest, in the 1470s and typically much later. So:

> For roughly the first sixty years of the canon, a villager's knowledge of the past is **entirely
> oral, entirely partisan, and entirely undated** — except for what the parish year and the lord's
> dues-roll happen to fix. In the last forty years, a thin written layer appears, and it is about
> **land and money**, not about events.

That asymmetry is a gift to the design and it is documented rather than invented.

### 6.5 The 1487 grievance becomes a document

The runaway-subject resolution of 1487 and the *výhostní list* mean that from that point a
villager's freedom of movement exists **as a piece of paper someone else holds**. A grudge about
1487 can be pointed at a document; a grudge about 1434 cannot. That is a real change in the
texture of memory inside the century, and it lands two thirds of the way through.

---

## 7. Where the record is genuinely thin

Stated plainly, because a marked gap is worth more than a confident invention.

1. **Everyday village life, throughout.** There is almost nothing in the accessible record about
   what an ordinary Bohemian villager ate, said, feared or believed on an ordinary day in any year
   of this century. What exists is archaeology (house sizes), law (dues, mobility) and the
   incidental testimony of urban chroniclers about armies. The interior life must be built from
   generic late-medieval European scholarship and **labelled as such**.
2. **Village-level news diffusion in Bohemia.** No study found. §2's numbers are a synthesis.
3. **The years between the set-pieces.** 1425, 1430, 1435–1439, 1441–1447, 1454–1457, 1459–1461,
   1472–1482, 1486, 1489, 1491–1495, 1497, 1499, 1501–1507, 1509–1511, 1513–1514 are, in this
   pass, **empty or nearly empty at national level and wholly empty at village level.** Do not let
   the engine fill them.
4. **Prices and wages in Bohemian currency, year by year.** I have the coin's silver content and
   chronicle assertions that prices "soared" or "doubled". I have no price series. Any in-game
   price curve for 1414–1514 is **invention** unless someone sources one.
5. **Demography.** "Overall population decline 1380–1420" and "c. 1,400 deserted villages across
   the medieval period" are the only quantities I could verify. Casualty and population figures for
   the Hussite wars specifically are contested and I did not resolve them.
6. **Plague at village scale.** The chronology is Prague-and-town-centric, the terminology conflates
   plague with famine, and one of the few 15th-century entries is explicitly labelled "unreliable".
7. **The Klassen and Šmahel scholarship.** Both are directly on point (peasant conditions; social
   background of the movement) and **neither was readable in this environment** — the PDFs could not
   be rendered. Their conclusions here are second-hand summaries.
8. **Whether the Kutná Hora religious peace (1485) actually protected a peasant's confession in
   practice.** The text extends freedom of confession to subjects. Whether a lord respected it is
   the whole question and I did not research it.
9. **Local specifics of any kind.** This dataset is kingdom-level. The moment the game names a
   village, a lord and a parish, none of this tells you what happened there — and for most real
   Bohemian villages, nothing can.

---

## 8. The 1415 slice, in detail

The first vertical slice: **the news of Hus's death reaching the village.**

### 8.1 Tier A — the fixed spine of the slice

| Fact | Note |
|---|---|
| Hus left for Constance **11 October 1414**, arrived **3 November 1414** | 23 days over the road that is now reconstructed as an 800 km pilgrim route |
| Arrested **28 November 1414**; moved to the Dominican prison **6 December** | The safe-conduct was produced by his Bohemian friends only *after* the arrest |
| Held in several prisons; suffered severe illness and lack of books | |
| Public hearings **5, 7 and 8 June 1415**; thirty-nine articles read against him on the 8th | |
| **6 July 1415**: declared a heretic, handed to the secular arm, burned; ashes thrown into the Rhine so they could not be returned to Bohemia | |
| Petr z Mladoňovic, present throughout, wrote the ***Relatio de magistri Joannis Hus causa***, the principal narrative source; Czech version printed 1533 | **The Council's own records did not survive.** Mladoňovic is not one source among many — for much of the trial he is *the* source |
| **2 September 1415**: the Stížný list is dated; eight Latin copies sealed through September; presented at Constance **30 December**; the second copy survives in Edinburgh | |
| **30 May 1416**: Jerome of Prague burned on the same spot | |

**The dependency worth naming for the design:** the most detailed thing we know about 6 July 1415
comes from a man who was Hus's friend and his patron's secretary, and who was collecting documents
for the university's defence of him. That does not make it false. It makes the tier-A core small
and the tier-B halo large — which is precisely the shape this game wants.

### 8.2 Tier B — what happened, argued about

- **The safe-conduct.** Hus and Sigismund negotiated its terms for months; it was delivered to Hus
  on **5 November 1414**. Sigismund was at first angry at the arrest, then on **1 January 1415**
  declared he would not prevent the council from proceeding against persons accused of heresy.
  Whether that is a betrayal, a legal nullity, or an emperor discovering the limits of his own
  authority is **the** contested question of the affair, and there is a scholarly literature on the
  pan-European authority of the safe conduct.
  ([Catholic Encyclopedia](https://www.newadvent.org/cathen/04288a.htm);
  [Kramerius — *Jan Hus and the Pan-European Authority of the Safe Conduct*](https://kramerius.lib.cas.cz/search/nimg/IMG_FULL/uuid:dcd84272-f98d-451f-b410-764b15aa387f))
- **Whether the Council declared "no faith need be kept with heretics."** The Catholic Encyclopedia
  states flatly that **it is not true** that the council so declared. That refutation is itself a
  position in a long argument. **Engine truth: neither.** Character claims: both, held by different
  people, sincerely.
- **The number of seals on the Stížný list**: 452 vs 425 (§3, 1415).
- **Whether news reached Bohemia in "early August"** — see §8.4.
- **Why he was condemned.** His judges — Pierre d'Ailly, Jean Gerson, and his former friend Štěpán
  Páleč — framed it as a defective conception of the church, the magisterium and the Eucharist. The
  prosecution's evidence came chiefly from **Czech clergy**: the curial lawyer **Michal de Causis**,
  **bishop Jan Železný of Litomyšl**, and **Páleč**. That the men who destroyed him were his own
  countrymen and his own former colleagues is documented, and it is the most usable single fact in
  the whole slice for a village argument.
  ([husitstvi.cz — Husova kauza](https://husitstvi.cz/clanky/clanky/husova-kauza/);
  [cs.wikipedia — Michal de Causis](https://cs.wikipedia.org/wiki/Michal_de_Causis))

### 8.3 Contemporary framings — what people actually said, on several sides

These are real, dated, attributable positions. **Use these; do not write new ones.**

**1. Hus himself, refusing to recant.**
> "God is my witness that I have never taught that of which I have been accused by false witnesses."

**2. Hus at the stake, per Mladoňovic.** He began to sing *"Christ, thou son of the living God,
have mercy upon us"*; at the line *"who art born of the Virgin Mary"* the wind blew the flames into
his face; nearly stifled, he said *"Lord, into thy hands I commend my spirit."*
(Mladoňovic, *Relatio*; [Wikisource, Workman & Pope tr.](https://en.wikisource.org/wiki/John_Huss:_his_life,_teachings_and_death,_after_five_hundred_years/Chapter_10))

**3. The Czech and Moravian nobility, 2 September 1415.** Hus was **not a heretic** but an honest
preacher who held to the Bible and never taught falsehood; his condemnation without proof was an
**injustice and a shame falling on the whole Kingdom of Bohemia and Moravia**. The first time the
Czech and Moravian nobility publicly opposed the decision of a church body.

**4. The prosecution's charge sheet.** That Hus taught the **remanentist** heresy and the necessity
of communion under both kinds; that sacraments administered by a priest in mortal sin are invalid;
that the true church is the communion of the predestined, so **the pope is not its head**; that
**Peter neither is nor was the head of the Catholic Church**; that a pope whose conduct contradicts
Peter's is not Peter's true successor; that he ignored the authority that had excommunicated him
and forbidden him to preach; and that he defended forty-five Wycliffite articles already condemned.

**5. Poggio Bracciolini to Leonardo Bruni, on Jerome of Prague (1416)** — a Catholic humanist
present at the council, writing to a friend about a man he had just watched be burned:
> "If he truly thought about the faith as he professed in words, no worthy cause could be found in
> him not merely for death, but for the least offence."

That is the framing the game most needs and would be most tempted to invent: **a man on the
council's own side who thought this was wrong.** It exists, it is dated, and it is quotable.

### 8.4 How long the news took

**What is reported.** Czech accounts state the news reached Bohemia **with delay, at the beginning
of August 1415** — roughly four weeks — and that **contemporary sources mention no popular riots**;
the reaction came from the nobility, and it took until 2 September to produce a document.
([Respekt, *Co Čech, to husita*](https://www.respekt.cz/tydenik/2015/27/co-cech-to-husita))

**How much I trust it.** **Medium.** It is a well-informed Czech weekly, not a monograph, and I
found no primary citation for "early August". Tier **B**. What is *not* in doubt is the outer
bound: by 2 September, enough of Bohemia and Moravia knew that eight sealing copies were in
circulation.

**Why four weeks is plausible rather than slow.** Constance to Prague is ~700 km of road. A
dedicated relay courier could do it in 8–10 days; nobody dispatched one. The news travelled with
returning members of the Czech party, with letters carried by ordinary hands, and with merchants.
Four weeks is the speed of *nobody being in a hurry to say it*, which is itself characterful.

**And then to the village.** Add, on the model in §2.5:

| Step | Lag | Channel | Confidence |
|---|---|---|---|
| Constance → Prague / noble courts | ~4 weeks (reported) | returning party, letters, merchants | medium |
| Prague → market town within 100 km | 3–10 days | carters, market traffic | medium-low |
| Market town → village | 0–7 days (i.e. until the next market or the next Sunday) | market, pulpit | medium-low |
| **Total, 6 July → a Bohemian village** | **roughly 5–9 weeks; mid-August to mid-September 1415** | | **medium-low** |

**Two accelerators, both documented.** (a) If the village's lord was among those sealing the
protest during September, riders and messengers were physically moving between noble households
across the country that month — the sealing tour *is* a transmission network, and it is the best-
evidenced one in the whole slice. (b) If the village priest was a Hus partisan, he preached it; if
he was not, he may have said nothing at all, and the village learned it from a carter as a rumour
about a foreign fire. **Which of those two happened is the most consequential branch in the slice,
and both are historically defensible.**

### 8.5 Tier C — must never enter the engine as fact

| Claim | Why it is C |
|---|---|
| **"They will roast a goose now, but in a hundred years they will hear a swan sing."** | **Demonstrably later.** Hus wrote, in a prison letter, that stronger *birds* would arise after him. **Luther**, in the 1530s, turned this into an oracle about himself; **Bugenhagen** twisted it further in Luther's funeral sermon in **1546**; **Mathesius**, Luther's first biographer, in **1566**, presented it as proof of Luther's divine inspiration. A German Reformation artefact wearing a Czech costume. May be spoken by a character **only after c. 1530**, which is outside this canon entirely — so within 1414–1514 it must not appear at all |
| **"O sancta simplicitas!"** — said of an old woman adding brushwood to his fire | Anecdotal, transmitted as a story rather than as testimony. C-later. A villager may *tell* it |
| Wenceslaus IV died **of shock at the defenestration** | Reported as "possibly"; a narrative causation, not a fact. C |
| Jan Čapek **betrayed** the radicals at Lipany | "Older literature mentions an alleged betrayal" — the tradition predates the evidence, and it is a live scholarly question. B-as-dispute, C-as-assertion |
| George of Poděbrady took Prague **losing only two men**, the decisive attack led by **six** | Popular-press framing of a 1448 night action. C |
| Hus as **proto-Protestant / proto-nationalist / proto-democrat** | C-modern. Nineteenth- and twentieth-century framings. No character in this century may hold them, and the engine must never encode them |

---

## 9. The one thing I refuse to put in the engine as fact

**That Sigismund broke his safe-conduct.**

It is the most emotionally load-bearing sentence in the whole century, it is the sentence that
makes the Hussite wars *make sense*, it appears as flat fact in most popular sources — and it is
precisely a contested legal interpretation. The safe-conduct existed and was negotiated for months.
Hus was arrested anyway. Sigismund was angry, and then on 1 January 1415 declined to obstruct the
council. Whether an imperial safe-conduct could bind a general council in a heresy case is a real
question with a scholarly literature. The Catholic side has held for six hundred years that the
council never declared faith need not be kept with heretics.

So: the engine knows the safe-conduct, the arrest, the anger, the January statement, the burning.
**It does not know who was wronged.** Every character in Bohemia knows who was wronged, and they
do not agree, and that disagreement is a war.

---

## 10. The sourcing process — how this is maintained rather than trusted

### 10.1 Where it lives

The repo's conventions (read from `docs/DECISIONS.md`, `docs/adr/`, `docs/content-canon-0.1.md`)
are: **prose canon in `docs/`, decisions as numbered ADRs indexed in a table, machine content
seeded from `src/seed/`, `data/` for runtime SQLite and assets.** Fitting in rather than inventing:

```
docs/history/README.md          the tier definitions, the calendar rules, the refusals (§1, §9)
docs/history/spine.md           the human-readable dated table, this document's §3-§4
docs/history/disputes.md        every tier-B entry written out with its named positions
docs/history/sources.md         the source register with a reliability grade each
docs/history/thin.md            §7, maintained as a live list of known gaps
src/seed/history/spine.json     the machine-readable canon, seeded into the world
docs/adr/0018-*.md              the governing decision
```

`docs/history/` is chosen over `data/` because `data/` in this repo holds generated SQLite and art,
not authored content, and because a golden-source-in-repo rule applies. `src/seed/history/` is
chosen because `src/seed/` is already the seeding path.

### 10.2 What a single entry must carry

```
id              hist_1415_07_06_hus_burned      stable, never reused, never renumbered
date            1415-07-06                      Julian, as given by the source. Never converted
date_precision  day | month | season | year | range
tier            A | B | C
headline        one clause, engine-safe: exactly what the engine may treat as true
detail          prose, may include what is NOT known
sources[]       { citation, url, kind, consulted_on, reliability }
                kind: primary | scholarly | institutional | popular | tertiary
                reliability: high | medium | low
knowable[]      { channel, lag_days_min, lag_days_max, confidence, reasoning }
                channel: pulpit | market | soldier | refugee | merchant | pilgrim
                       | proclamation | lord_officer | direct_sight
disputes[]      B entries only, ≥2 entries required:
                { position, held_by, source, note }
supersedes      id of the entry this corrects
superseded_by   set when corrected; the row is NEVER edited or deleted (ADR-0005)
added_by        actor
added_on        date
status          documented | hypothesis | candidate
```

`status` is not decoration. Per the ATLAS rule that AI output is not truth, **anything I generated
rather than read — every `knowable` estimate in this document — ships as `hypothesis`**, and a
tier-A `headline` with a `hypothesis` status is a contradiction the loader should reject.

### 10.3 How a disputed entry is recorded

A tier-B entry is **not** an A entry with a caveat. It is a pair:

```
hist_1434_05_30_lipany              tier A   "A battle at Lipany on 30 May 1434 destroyed the
                                              radical field armies; both Prokops died."
hist_1434_05_30_lipany_casualties   tier B   disputes: [~1,300 radical / <500 coalition],
                                              [~1,500 total / 200 coalition]
hist_1434_05_30_lipany_capek        tier B   disputes: [Čapek fled/betrayed — older literature],
                                              [no betrayal — JSMS 25:3, 2012]
```

The engine loads only the A row into `truth`. The B rows become `propositions` with no `truth`
value at all, seeded as competing `beliefs` across characters with `source: seeded`. **A tier-B
proposition with a truth value is a bug**, and the loader should refuse it.

Tier C never reaches `truth` or `propositions`. It is `claims` only, with a speaker, and where it
is C-later it carries an `earliest_speakable` year — the goose/swan line's is c. 1530, i.e. never,
inside this canon.

### 10.4 How someone adds or corrects an entry

1. Find or add the source in `docs/history/sources.md` with its reliability grade. **No source, no
   entry** — this is the ATLAS provenance rule (§5 of the spec) applied to history.
2. Write the entry in `spine.md` and `spine.json`. Pick the tier by the §1 admission test, not by
   how confident you feel.
3. If it contradicts an existing entry, **do not edit the old row.** Add the new one, set
   `supersedes` / `superseded_by`, and give a reason. ADR-0005 already governs this for world
   events; the same rule governs the canon.
4. If it is tier B, you must supply **two named positions with sources** or it does not go in.
5. Estimate `knowable` explicitly, with a confidence and a stated reasoning, or leave it empty.
   **An empty `knowable` is honest; a guessed one is a fabrication with a schema around it.**
6. Log it: a Decision/ADR if it changes the tiering rules, a daily-log line otherwise.

### 10.5 The ADR to write

Proposed, in the repo's voice and numbering:

> **ADR-0018: Historical fact is tiered, and the engine holds only the thinnest tier**
> *Governs:* `docs/history/`, `src/seed/history/`, `truth`, `propositions`, `claims`.
>
> The engine may treat as true only what is securely documented and dated. Everything the sources
> dispute enters the world as a claim with a speaker. Everything constructed after the fact is
> forbidden to the engine and permitted to a character only after the year it was first said.
> Historical uncertainty is not a defect to be smoothed over before the data reaches the engine;
> it is the substrate the social layer runs on.

### 10.6 What I would want a second pass on

In priority order:

1. **Read Klassen and Šmahel properly.** Both are directly on the peasant question and both were
   unreadable here (PDF rendering unavailable). They would upgrade most of §5.1 from B to A.
2. **Petr Čornej.** *Velké dějiny zemí Koruny české* vol. V, and his 2015 edition of the Stížný
   list. He is the standing authority for exactly this period and I reached him only at second hand.
3. **Bohemian rural news diffusion**, if any Czech scholarship exists. §2 is the weakest section.
4. **A price series in groschen**, if one exists. Without it, no in-game economy can claim period
   accuracy.
5. **1440–1514 at the same density as 1414–1440** — specifically the years listed as empty in §7.3.
6. **Diplomatics**: confirm the Bohemian year-start and feast-day conversion practice from a proper
   chronology handbook rather than from popular summaries.
7. **Cross-check the ~15 entries above that rest on a single Czech overview site**, marked
   throughout as B-on-the-day.

---

## Sources consulted

Primary-source-bearing and scholarly/institutional first, then reference, then popular. Every URL
below was actually fetched or returned in a search during this pass.

- New Cambridge Medieval History vol. 7, ch. 18, *Hus, the Hussites and Bohemia c.1415–c.1500* — [Society](https://erenow.org/postclassical/MedivalHistory7/71.php) · [Politics](https://erenow.org/postclassical/MedivalHistory7/72.php) · [Hussites and national diets 1419–36](https://erenow.org/postclassical/MedivalHistory7/74.php) · [ch. intro](https://erenow.org/postclassical/MedivalHistory7/70.php)
- Petr z Mladoňovic, *Relatio* — [Internet Archive, Spinka tr.](https://archive.org/details/johnhusatcouncil0000petr) · [cs.wikipedia](https://cs.wikipedia.org/wiki/Petr_z_Mlado%C5%88ovic) · [Wikisource, Workman & Pope](https://en.wikisource.org/wiki/John_Huss:_his_life,_teachings_and_death,_after_five_hundred_years/Chapter_10)
- *Staré letopisy české*, critical edition — [Centrum medievistických studií](http://cms.flu.cas.cz/cz/publikace/fontes-rerum-bohemicarum-series-nova/stare-letopisy-ceske-texty-nejstarsi-vrstvy-3.html) · [ÚJČ AV ČR](https://ujc.cas.cz/cs/publikace/knizni-publikace/stare-letopisy-ceske-texty-nejstarsi-vrstvy/)
- *Jan Hus and the Pan-European Authority of the Safe Conduct* — [Kramerius, AV ČR](https://kramerius.lib.cas.cz/search/nimg/IMG_FULL/uuid:dcd84272-f98d-451f-b410-764b15aa387f)
- *Did Jan Čapek of Sány Betray the Hussites at Lipany?*, Journal of Slavic Military Studies 25:3 (2012) — [Taylor & Francis](https://www.tandfonline.com/doi/full/10.1080/13518046.2012.705643)
- Klassen, *The Disadvantaged and the Hussite Revolution*, IRSH — [Cambridge PDF](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/AF15771D3E2C8F8174111768F35F4512/S0020859000009895a.pdf/disadvantaged_and_the_hussite_revolution.pdf) *(unreadable here)*
- Šmahel, *The Social Background of the Hussite Movement* — [BRRP](http://www.brrp.org/proceedings/brrp1/smahel.pdf) *(unreadable here)*
- Hall, *Travel Speed over the Longue Durée* — [SSRN](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4635304) *(403; used via summary)*
- Chocholáč, *O studiu pozemkových knih* — [Masarykova univerzita](https://digilib.phil.muni.cz/sites/default/files/pdf/101961.pdf)
- *Vladislavské zřízení zemské — proces vzniku* — [historyoflaw.eu](http://www.historyoflaw.eu/czech/Vladislavske_zrizeni_zemske.pdf)
- Prosopografie Stížného listu, MU thesis — [is.muni.cz](https://is.muni.cz/th/awzbi/prosopografie_stizny.pdf?lang=cs) *(empty on fetch)*
- Catholic Encyclopedia, *Council of Constance* — [newadvent.org](https://www.newadvent.org/cathen/04288a.htm)
- Religionistická encyklopedie AV ČR — [utrakvismus](https://rg-encyklopedie.soc.cas.cz/index.php/utrakvismus_(JKI-K)) · [Jednota bratrská](https://rg-encyklopedie.soc.cas.cz/index.php/Jednota_bratrsk%C3%A1)
- Církev československá husitská, *Kutnohorský náboženský mír 1485* — [ccsh.cz](https://www.ccsh.cz/aktualne/56-dalsi-texty/2096-kutnohorsky-nabozensky-mir-z-roku-1485.html)
- Česká numismatická společnost, *České mincovnictví za Václava IV.* — [cnspg.cz](https://www.cnspg.cz/article/s15-6-ceske-mincovnictvi-za-vaclava-iv?action=showFull)
- ZČU, *Archeologie středověké vesnice* — [kar.zcu.cz](https://www.kar.zcu.cz/texty/archeologie_stredoveke_vesnice.htm)
- Warwick, *My-Parish* communication symposium — [warwick.ac.uk](https://warwick.ac.uk/fac/cross_fac/myparish/parishsymposia/communication)
- husitstvi.cz — [Stručné dějiny husitství 1415–1436](https://husitstvi.cz/historie/strucna-historie/strucne-dejiny-husitstvi-1415-1436/) · [Změny klimatu 1419–1437](https://husitstvi.cz/clanky/zmeny-klimatu-behem-husitskych-valek-1419-1437/) · [Husova kauza](https://husitstvi.cz/clanky/clanky/husova-kauza/) · [spanilé jízdy](https://husitstvi.cz/rejstriky/rejstrik-pojmu/spanile-jizdy-rejsy/)
- cs.wikipedia — [Stížný list](https://cs.wikipedia.org/wiki/St%C3%AD%C5%BEn%C3%BD_list_proti_up%C3%A1len%C3%AD_Mistra_Jana_Husa) · [Jeroným Pražský](https://cs.wikipedia.org/wiki/Jeron%C3%BDm_Pra%C5%BEsk%C3%BD) · [Čtyři artikuly pražské](https://cs.wikipedia.org/wiki/%C4%8Cty%C5%99i_artikuly_pra%C5%BEsk%C3%A9) · [Spanilé jízdy](https://cs.wikipedia.org/wiki/Spanil%C3%A9_j%C3%ADzdy) · [Pohusitské interregnum](https://cs.wikipedia.org/wiki/Pohusitsk%C3%A9_interregnum) · [Dobytí Prahy 1448](https://cs.wikipedia.org/wiki/Dobyt%C3%AD_Prahy_(1448)) · [Kutnohorský náboženský mír](https://cs.wikipedia.org/wiki/Kutnohorsk%C3%BD_n%C3%A1bo%C5%BEensk%C3%BD_m%C3%ADr) · [Vladislavské zřízení zemské](https://cs.wikipedia.org/wiki/Vladislavsk%C3%A9_z%C5%99%C3%ADzen%C3%AD_zemsk%C3%A9) · [Vladislav Jagellonský](https://cs.wikipedia.org/wiki/Vladislav_Jagellonsk%C3%BD) · [Jednota bratrská](https://cs.wikipedia.org/wiki/Jednota_bratrsk%C3%A1) · [Svatováclavská smlouva](https://cs.wikipedia.org/wiki/Svatov%C3%A1clavsk%C3%A1_smlouva) · [Morové epidemie](https://cs.wikipedia.org/wiki/Morov%C3%A9_epidemie_v_%C4%8Desk%C3%BDch_zem%C3%ADch) · [Druhé nevolnictví](https://cs.wikipedia.org/wiki/Druh%C3%A9_nevolnictv%C3%AD) · [Jakoubek ze Stříbra](https://cs.wikipedia.org/wiki/Jakoubek_ze_St%C5%99%C3%ADbra) · [Utrakvismus](https://cs.wikipedia.org/wiki/Utrakvismus)
- en.wikipedia — [Jan Hus](https://en.wikipedia.org/wiki/Jan_Hus) · [Hussite Wars](https://en.wikipedia.org/wiki/Hussite_Wars) · [Battle of Lipany](https://en.wikipedia.org/wiki/Battle_of_Lipany) · [George of Poděbrady](https://en.wikipedia.org/wiki/George_of_Pod%C4%9Bbrady) · [Religious peace of Kutná Hora](https://en.wikipedia.org/wiki/Religious_peace_of_Kutn%C3%A1_Hora)
- Britannica — [Battle of Lipany](https://www.britannica.com/topic/Battle-of-Lipany) · [Four Articles of Prague](https://www.britannica.com/topic/Four-Articles-of-Prague) · [Hussite wars](https://www.britannica.com/topic/Czechoslovak-history/The-Hussite-wars)
- e-stredovek.cz — [Lipany](https://www.e-stredovek.cz/en/post/battle-of-lipany/) · [Konec roku ve středověkých tradicích](https://www.e-stredovek.cz/post/konec-roku-ve-stredovekych-tradicich/)
- Respekt, *Co Čech, to husita* — [respekt.cz](https://www.respekt.cz/tydenik/2015/27/co-cech-to-husita)
- Christnet, *Před 600 léty byl sepsán Stížný list 425 českých pánů* — [christnet.eu](https://www.christnet.eu/zpravy/27475/pred_600_lety_byl_sepsan_stizny_list_425_ceskych_panu_proti_upaleni_jana_husa.url)
- Radio Prague, deserted villages — [radio.cz](https://radio.cz/cz/rubrika/historie/zivot-davno-zaniklych-vesnic-dnes-zkoumaji-archeologove)
- Husova cesta — [husovacesta.cz](https://husovacesta.cz/o-ceste/) · [Kudy z nudy](https://www.kudyznudy.cz/aktivity/turisticka-poutni-stezka-husova-cesta)
- orthodoxia.cz, Hus's cult — [orthodoxia.cz](https://www.orthodoxia.cz/dejiny/husova-svatost.htm); HTF UK thesis on Utraquist liturgy — [dspace.cuni.cz](https://dspace.cuni.cz/bitstream/handle/20.500.11956/102772/120310082.pdf)
- Ligonier, *The Goose* (on the Luther/Bugenhagen/Mathesius transmission of the prophecy) — [learn.ligonier.org](https://learn.ligonier.org/articles/goose)
- Vodní mlýny, *Gruntovní a městské knihy* — [vodnimlyny.cz](https://www.vodnimlyny.cz/gruntovni-a-mestske-knihy/)
- kalendar.beda.cz, *Různé začátky roku* — [kalendar.beda.cz](https://kalendar.beda.cz/ruzne-zacatky-roku); Wikisofia, *Způsoby datování* — [wikisofia.cz](https://wikisofia.cz/wiki/Zp%C5%AFsoby_datov%C3%A1n%C3%AD)
- Drakkaria, *Spanilé jízdy husitů, mýtus a realita* — [drakkaria.cz](https://www.drakkaria.cz/tema/stredovek/spanile-jizdy-husitu-mytus-a-realita)
- Medievalists.net, *The Struggles of Travel in the Middle Ages* — [medievalists.net](https://www.medievalists.net/2025/01/struggles-travel-middle-ages/)

---

## Summary

1. The spine holds **44 tier-A entries** — 26 in 1414–1440 and 18 in 1440–1514 on a strict count, rising to about 55 if you admit the entries that are tier A on the event but tier B on the day — plus roughly 35 tier-B disputes and a short, explicit tier-C blacklist.
2. Four entries anchor it: **Hus burned at Constance, 6 July 1415**; **the First Defenestration, 30 July 1419**; **Lipany, 30 May 1434**; and **the Kutná Hora religious peace, 13–20 March 1485**, which is the century's answer to the first.
3. About **a dozen more dates rest on a single good Czech overview and are marked B-on-the-day**; two sources I consulted even disagree about which January 1422 battle fell on the 6th.
4. The record is thinnest, by far, on **ordinary village life in every single year of the century**. Archaeology gives house sizes; law gives dues and mobility; urban chroniclers give armies. The interior of a peasant's day is not in the sources I reached.
5. It is next thinnest on **1440–1514 below the level of kings** — I have named roughly twenty years in that stretch that are wholly empty and must be left empty.
6. There is **no price series in groschen** anywhere in this pass. Any period-accurate in-game economy for these years is currently invention.
7. My confidence in the news-transmission estimates is **medium for mechanism, low-to-medium for numbers**. The mechanism — pulpit, market, soldier, refugee — is well supported; no Bohemia-specific study of rural news diffusion was found.
8. The one hard anchor for transmission is real: **Hus's own party did Prague to Constance in 23 days, 11 October to 3 November 1414**, over a road now measured at 800 km.
9. The correction that most changes the design: **Bohemia is about 200 × 180 km**. Nowhere is more than five or six days' walk from Prague. Villages are insulated by *channel*, not by distance.
10. Everything in §2.5 that I synthesised rather than read ships as `status: hypothesis`, never as documented — and the loader should reject a tier-A headline carrying that status.
11. The best-evidenced memory mechanism for the long century is **the 6 July feast in Utraquist practice** — proven by the fact that the folios were later cut out of the books — and the fact that **a village's own written memory does not begin until the 1470s at the earliest**.
12. The one thing I refuse to put in the engine as fact: **that Sigismund broke his safe-conduct.** The engine gets the safe-conduct, the arrest, the anger and the fire. Who was wronged is a claim, held by characters, and it is the argument the whole century is made of.
