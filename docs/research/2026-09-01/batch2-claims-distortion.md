# Batch 2 — CLAIM gets a writer, BELIEF gets a distance

**Actor:** Claude Code (`actor_type: claude`) · **Source:** claude · **Project:** Living Village
**Date:** 2026-09-01 · **Serves:** ADR-0016 stations **CLAIM** (was ABSENT) and **BELIEF** (was THIN),
architecture doc §6 steps 3 and 4.

Files touched: `src/agent/beliefs.ts`; the `gossip` handler in `src/world/engine.ts`; the `beliefs`
and `claims` schema plus three additive `ADDED_COLUMNS` entries in `src/core/db.ts`; the `Belief`
and `Claim` types in `src/core/types.ts`. Nothing else. `src/agent/native.ts` and `test/` were left
alone (other agents' territory).

---

## 1. What a gossip now writes

### Schema

`claims` already held `id, proposition_id, value, asserted_by, deceptive, hops, created_tick`.
Two columns were missing for "who they had it from, and how sure they were"; one was missing on
`beliefs` for distance. All three are added the way this project adds columns — in `SCHEMA` **and**
in `ADDED_COLUMNS`, additive, never a drop (the first cut only did the second half; every existing
entry in that list has a matching `SCHEMA` line, and `migrateColumns` swallows its own failures, so
a column that only exists there is a column an INSERT can trip over inside a phase transaction):

| column | definition | why |
|---|---|---|
| `claims.confidence` | `REAL NOT NULL DEFAULT 0.5` | how sure the speaker was **as they said it**. "Josef says X" and "Josef reckons X, maybe" are different statements. |
| `claims.heard_from` | `TEXT` | who the speaker had it from; `NULL` = they saw it themselves. The provenance chain. |
| `beliefs.hops` | `INTEGER NOT NULL DEFAULT 0` | mouths between this belief and the witness. 0 = you were there. Sanctioned by the task; without it certainty has nothing to decay against. |

Migration verified against a pre-existing world: a `batch2.sqlite` rebuilt without the three columns
gained all three on the next `openDb`, 618 belief rows and 9 claim rows intact.

The owner's six fields map as: **heard_from** → new column; **confidence** → new column;
**believes** → the existing `deceptive` flag (a claim the speaker does not believe is a lie, and
`lie` is a later verb — `gossip` writes 0 and the column waits for it);
**willingness_to_share**, **secrecy**, **emotional_relevance** → *not added*. They are properties of
a person weighing whether to speak, not of the statement; they belong to the teller's cognition
(`native.ts`, where the sensitivities already are); and a column with no writer and no reader is
exactly the dead storage ADR-0016 complains about. Named in the handoff, §5.

### A real claim row, every column

Second-hand, from the 45-day world run (`batch2.sqlite`, seed 777) — Pell passing on a thing Tovin
had told him:

| id | proposition_id | value | asserted_by | heard_from | confidence | deceptive | hops | created_tick |
|---|---|---|---|---|---|---|---|---|
| `claim_00014` | `prop_0003k` (`stole(ch_elara, grain)`) | 0.925 | `ch_pell` | `ch_tovin` | 0.75 | 0 | 1 | 169 |

Read it aloud: *at tick 169 Pell asserted that Elara stole grain, at strength 0.925, being 75 % sure
of it, having had it from Tovin, one mouth from whoever saw it, and not lying.* Every one of those
clauses was unrecoverable yesterday. The 43 other claims in the run are first-hand
(`heard_from = NULL`, `confidence = 1`, `hops = 0`) — people telling what they saw.

`messages.claim_id` has had a column and no writer since ADR-0002. The handler now inserts one
message row per telling carrying the claim id, `text = ''`, `delivered = 1`, `spoken = 1`: the
utterance's **identity**, not its wording. The text stays empty on purpose — words are the voice
layer's business and a model may not author the record of a fact (I-2). Every reader of `messages`
in `src/` and `test/` either filters `text != ''` / `LENGTH(text) > 0` or `delivered = 0`, so the
row is inert to the inbox, the conversation view, the speech dossier and the (switched-off) Qwen
rewriter — checked one by one.

**The claim is written before, and independently of, the hearing.** A statement was made whether or
not it was believed — `heardThat` may refuse it as weaker than what the hearer already saw, or
refuse it outright as coming from a man they do not credit, and the claim still happened. In the
45-day run 44 claims were asserted and 18 became beliefs; the other 26 were told to people who had
already seen the thing. That gap is the invariant working: claim ≠ belief.

---

## 2. Retelling degrades — the four-hop table

Credence is now a function of **three** things, not one:

```
credence = clamp01(speakerConfidence) × clamp01(0.30 + 0.45 × trust) × 0.8^(hops-1)
value    = 0.5 + (spokenValue - 0.5) × (0.4 + 0.6 × credence)      // only for 0..1 strengths
error    = min(0.6, 0.2 + 0.15 × (hops-1))
hops     = speakerHops + 1
```

The speaker's own confidence used to be passed in and thrown away; it is now the ceiling on what the
hearer can hold — a doubtful man cannot make a certain one. The hop decay is what trust cannot
repair: every extra mouth is another chance to have got it slightly wrong. Trust below −0.67 zeroes
the term, and a hearing worth nothing writes **no belief at all** — the claim records that he said
it, and the hearer's head stays his own. `sawThat`/`witness` reset `hops` to 0, so seeing a thing
yourself puts you back at the witness.

### The probe: four people, one thing seen, three retellings

All three tellings go through the real `execute()` with `type: 'gossip'`; the only scaffolding is
putting the pair in one room and setting the hearer's trust to 0.40 (`chain-probe.ts`, this
directory). Proposition `unfaithful(Ivo Sarn, Tam Reed)`; Bela saw it.

| hop | telling | speaker conf | hearer trust | credence | value | error | hops |
|---|---|---|---|---|---|---|---|
| 0 | Bela Ruskin (witness) | — | — | **1.000** | **1.000** | 0.00 | 0 |
| 1 | Bela → Dren Coll | 1.000 | 0.40 | **0.480** | **0.844** | 0.20 | 1 |
| 2 | Dren → Elara Finn | 0.480 | 0.40 | **0.184** | **0.676** | 0.35 | 2 |
| 3 | Elara → Hale Dorn | 0.184 | 0.40 | **0.057** | **0.576** | 0.50 | 3 |

Before this change the same chain measured 1 → 1 → 1 → 1 on value and 0.2 → 0.2 → 0.2 → 0.2 on
confidence: a rumour was as good as an eyewitness at the fourth remove. Now Hale holds "something of
the sort, apparently" at 6 % confidence; `socialKnowledge` orders by confidence so it sinks, the
speech dossier's 0.5 cut-off will not let him say it as fact, and one more mouth kills it.

### The same thing, unauthored, in the world run

Nobody arranged this one. Tovin saw Elara take grain; the story reached Dren two mouths later:

| holder | value | confidence | source | from | hops | tick |
|---|---|---|---|---|---|---|
| `ch_tovin` | 1.000 | 1.00 | witnessed | — | 0 | 136 |
| `ch_pell` | 0.925 | 0.75 | told | `ch_tovin` | 1 | 139 |
| `ch_dren` | 0.716 | 0.18 | told | `ch_pell` | 2 | 169 |

---

## 3. Where the line falls against textual mutation

The owner's picture — *"I saw Václav in the evening with Anna"* → *"Josef says Václav has something
going with Anna"* → *"Václav is cheating on his wife, apparently"* — is **two** phenomena, and only
one of them is the engine's.

**Engine (implemented here):** the erosion of certainty and the widening of the claim, in data. The
proposition id never changes. What changes is `confidence` (1 → 0.48 → 0.18 → 0.06), `value`
(1 → 0.84 → 0.68 → 0.58, drifting toward the indeterminate 0.5), `error` (0 → 0.5) and `hops`
(0 → 3). That is "apparently", expressed as numbers.

**Not the engine (deliberately absent):** the words. No sentence is rewritten, no proposition is
swapped for a stronger one, no new subject or object is invented. An engine that turned
`courting(V,A)` into `unfaithful(V,wife)` as it travelled would be authoring a fact nobody asserted
— I-2 lost at the exact place ADR-0016 says it is most often lost, a model-shaped write wearing
engine clothing. Hedging the wording is `voiceRumour`'s job, downstream of the row, on a sentence
the deterministic system already fixed; the model may change how a thing is said and never what is
said. In one line: **the data widens, the sentence does not.**

Honest limit on that widening, found in adversarial review and worth stating: `value` can never
cross 0.5 (the sharpness floor guarantees it), and every current reader of `beliefs.value`
thresholds at exactly 0.5 — so today the drift is *recorded* fully and *acted on* nowhere. The
column that already changes behaviour is `confidence`. Making the widening bite means teaching
`accuse` (`engine.ts:~4578`, currently `value > 0.5` with confidence ignored) and the dossier to
read confidence; both are outside this batch's two files. Handoff §5.

---

## 4. Verification

- **Probe** — `chain-probe.ts` here; output above, plus three claim rows, three `messages` rows with
  non-null `claim_id`, four belief rows. `node --no-warnings <scratch>/chain-probe.ts`.
- **World** — `node --no-warnings src/run.ts --fresh --days 45 --seed 777 --quiet --db <scratch>/batch2.sqlite`.
  4367 acts, 752 refused (85 % accepted), 46 days, clean exit. `data/world.sqlite` and port 8787
  were never touched. The batch 1 agent's native `gossip` generator had landed by the time this ran,
  so the run is **organic**: 44 `Gossiped` events, **44 claims rows** (the first this codebase has
  produced in a native run — the table had been empty since ADR-0002), 44 messages carrying a claim
  id, 18 `told` beliefs, one claim asserted second-hand, one belief at `hops = 2`.
- **Adversarial review** — a subagent with no conversation context audited the diff. Every SQL
  placeholder/column arity checked clean; migration order and fresh-DB safety confirmed; the
  empty-text message row shown inert to all six readers of `messages`. Its five actionable findings
  were fixed before this report: the missing `SCHEMA` halves, a doc comment that misstated the trust
  floor, an exported helper with no caller and an off-by-one frame in its signature, a `Gossiped`
  payload that mixed the speaker's confidence with the hearer's hop count, and the `Belief`/`Claim`
  types left behind by the new columns.
- **`npm test`** — see §6.

---

## 5. Handoff

1. **`src/agent/voice.ts:~1033`, `hopsFromConfidence`** carries its own note: *"when `claims` gains a
   writer this should read `hops` and this function should go."* It now can — the `Gossiped` payload
   carries the teller's real `hops`. Two lines, in someone else's file, so left undone. The payload
   is deliberately all one frame (the claim **as spoken**): `confidence` and `hops` are both the
   teller's, so the swap is safe.
2. **Make the widening bite.** `accuse` (`engine.ts:~4578`) and `speech.ts:188` both read
   `value > 0.5` and ignore `confidence` entirely, so a rumour from a man you barely credit clears
   the same bar as a thing you saw. That is the natural next reader of this batch's numbers.
3. **`WORTH_TELLING` (batch 1, `native.ts`) caps organic chains at about two hops** now that
   confidence actually falls — the 45-day run reached `hops = 2` once and never 3. If longer chains
   are wanted, that threshold is the dial, not the decay constants.
4. **The `>=` guard in `heardThat`** is unchanged: hearsay never overwrites something held more
   confidently. Architecture §6 step 3 also wants `>=` relaxed to `>` "so corroboration accumulates"
   — but `>` alone accumulates nothing, it only permits an equal-strength overwrite. Real
   corroboration (a second independent mouth agreeing should *raise* confidence, a disagreeing one
   lower it) is a separate mechanic with its own decisions, and was out of scope for the minimal
   honest core. Named, not smuggled. `toldAbout` uses `>` — the two guards should be made to agree.
5. **`willingness_to_share`, `secrecy`, `emotional_relevance`** have no column and no writer:
   teller-side psychology, belongs with the gossip candidate generator.
6. **`claims.deceptive` still has only the constant 0.** It is the seam for `lie`, which §7
   deliberately defers until claims are stable. They now are.
7. **Nothing reads `claims` back yet.** Attribution in the UI ("*Josef says*…") and `/api/why`
   walking a claim chain are both now possible and both unwritten; `claims` has no index and no FK.

---

## 6. `npm test`

`npm test` run twice — once on the first cut, once after the review fixes. Both times:

```
tests 222 · pass 221 · fail 1 · cancelled 0 · skipped 0 · todo 0 · duration 649 s
```

The single failure is `test/chain.test.ts:345` — *"theft is rare because people can eat, not because
it was made expensive"* (seed 7: 104 thefts, 15 of 34 alive). That is the known food-chain bug,
already failing before this batch and untouched by it: nothing here changes hunger, price, or the
theft candidate. **221 pass / 1 fail, unchanged.**

---

## Summary

1. **Claims persist.** The `gossip` handler writes a `claims` row — the table's first writer since ADR-0002 — and stamps its id on a `messages` row, the first non-null `claim_id` in the project.
2. **A real row:** `claim_00014 | prop_0003k stole(ch_elara, grain) | value 0.925 | asserted_by ch_pell | heard_from ch_tovin | confidence 0.75 | deceptive 0 | hops 1 | created_tick 169`.
3. Two columns added for it (`claims.confidence`, `claims.heard_from`) plus `beliefs.hops`, each in `SCHEMA` and `ADDED_COLUMNS`, additive; migration verified on an existing world with no row loss.
4. **The claim is written before and independently of the hearing** — 44 claims asserted in a 45-day run, 18 became beliefs. Claim ≠ belief ≠ fact holds in data, not just in the ADR.
5. **Retelling degrades.** `credence = speakerConfidence × (0.30 + 0.45·trust) × 0.8^(hops-1)`; a hearing worth nothing writes no belief, only a claim.
6. **Four-hop probe** through the real `execute()`, trust 0.40 throughout — conf 1.000 → 0.480 → 0.184 → 0.057.
7. …with value drifting off certainty in step: 1.000 → 0.844 → 0.676 → 0.576, error 0 → 0.20 → 0.35 → 0.50, hops 0 → 1 → 2 → 3.
8. **Unauthored confirmation:** in the 45-day world Tovin saw Elara take grain (1.00/1.00/h0), told Pell (0.925/0.75/h1), Pell told Dren (0.716/0.18/h2).
9. **The line against textual mutation:** the data widens, the sentence does not. Certainty and sharpness erode in columns; the proposition id, subject and object are never rewritten. Wording is `voiceRumour`'s, downstream, on a sentence the engine already fixed (I-2).
10. **Honest limit:** every current reader of `beliefs.value` thresholds at 0.5 and the drift never crosses it, so the widening is recorded fully and acted on nowhere yet — `accuse` and the dossier need to read `confidence`.
11. **Handoff:** kill `hopsFromConfidence` (payload now carries real `hops`); make `accuse` read confidence; `WORTH_TELLING` is what caps organic chains at 2 hops; `>=`/`>` guards disagree; corroboration, `lie`, and any reader of `claims` remain unbuilt.
12. **`npm test` 221 pass / 1 fail** — the known `chain.test.ts` food bug, unchanged. `data/world.sqlite` and port 8787 untouched throughout.
