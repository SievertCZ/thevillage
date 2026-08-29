# Backlog — mapping the specs to what is actually built

Status: `done` = implemented and exercised by a run · `partial` = works but thin ·
`todo` = not started · `deferred` = deliberately not now, with a reason.

Two specs feed this: **Spec A** (persistent world of players + autonomous AI
inhabitants, 26 sections) and **Spec B** (World as a standalone world that an
existing external mind — Noir — can enter as one inhabitant, 25 questions).
Where they disagree, Spec B wins: it is the later and more specific one.

Every status below was checked against the code, and every number comes from a
verification run — `node src/run.ts --fresh --days 7` followed by
`node src/metrics/report.ts` — rather than from the previous version of this
file.

---

## Core invariant

> **World owns reality. Agents own experience.**
> The world has physics, rules and a shared language of acts. Every significant
> inhabitant may bring their own mind.

---

## Spec B — the 25 questions

| # | Question | Status | Where |
|---|---|---|---|
| 1 | Where does Noir end and World begin? | done | `docs/ARCHITECTURE.md`, ADR-0006 |
| 2 | Responsibility of the World Adapter | done | `src/adapter/server.ts` |
| 3 | How to represent perception | done | `src/world/perception.ts` |
| 4 | How to represent action/intention | done | `src/world/grammar.ts` |
| 5 | Persistent time | done | `src/world/clock.ts`; tick derived from the real clock, four paces |
| 6 | Events | done | `events` table, `World.emit` |
| 7 | Beings meeting each other | done | co-presence checks in `execute` |
| 8 | Conversation without a central orchestrator | partial | `speak` + `messages`; no threading, and `speak` is 50% of all acts |
| 9 | Online/offline actors | partial | offline humans idle; `steward_mode` is a stored column with no logic |
| 10 | Storing objective history | done | append-only `events` |
| 11 | Subjective experience into an existing memory | partial | `externalReasonRefs`; no push-back API yet |
| 12 | Stopping World from taking over cognition | done | ADR-0006; no native loop for `external` |
| 13 | Connecting a human client | done | `public/index.html`, current with the account-gated join |
| 14 | Connecting an external AI agent | done | same endpoints + token; `examples/external-mind.ts` |
| 15 | Identity and authentication | done | `src/adapter/auth.ts`, ADR-0009, ADR-0014 |
| 16 | Capability security | done | server-side precondition checks, ADR-0007 |
| 17 | ComfyUI persistent visual identity | partial | two providers behind one interface; art kept on disk; `visual_identities` never written |
| 18 | Minimal vertical slice | done | `src/seed/village.ts` |
| 19 | Measuring whether Noir acted autonomously | done | `src/metrics/report.ts` M1; inconclusive with no player in the world |
| 20 | Measuring whether Noir changed the world | done | `src/metrics/report.ts` M2, causal ancestry walk |
| 21 | World lives without Noir | done | verified: 7 days, 772 accepted acts, no player, idle rate 0 |
| 22 | Causal traceability | done | `causal_edges`, `/api/why`; coverage 0.879 |
| 23 | Reusing existing Noir/ATLAS | todo | the atelier contract is the only shared surface so far |
| 24 | Architectural invariant holds | done | enforced by the `mind` / `nature` split, ADR-0011 |
| 25 | Product idea | done | `README.md` |

## Spec A — the 26 sections

| # | Section | Status | Note |
|---|---|---|---|
| 1–2 | Vision, core loop | done | README |
| 3 | World simulation architecture | done | six layers |
| 4 | Agent architecture | done | native utility cognition, deciding from belief |
| 5 | Memory | partial | written and retrieved; nothing ever fades (`memories.faded` has no writer) and there is no consolidation pass |
| 6 | Knowledge / belief | partial | `beliefs` is live for `has_stock`; `claims` still has no writer, so rumour and deception do not propagate |
| 7 | Relationship model | done | 8 dims, bonds, gift meaning, decay, intimacy ladder |
| 8 | Goals & motivation | partial | motivations drive scoring; the `goals` table has no writer |
| 9 | Economy | partial | production and prices work; trade is 2.5% of acts and the town is unvisited |
| 10 | Event system | done | |
| 11 | Causality | done | written at commit time; coverage 0.879 against a 0.95 target |
| 12 | Human ↔ AI | done | `mind` is public, same grammar, same preconditions |
| 13 | Agent ↔ agent | partial | no negotiation protocol; employment is the first two-sided act |
| 14 | Time | done | four phases a day, real-clock anchored, acts have duration |
| 15 | Death / inheritance | todo | nothing sets `alive = 0`; starvation announces and never kills |
| 16 | AI cost control | done by design | no language model anywhere in the codebase; `llm_calls` is 0 by construction |
| 17 | Anti-chaos / anti-hallucination | partial | price band + closed grammar; ADR-0008 |
| 18 | Observer | done | `/api/world`, `/api/character`, `/api/why` |
| 19 | Chronicler | todo | table exists, no writer |
| 20 | Data model | done | `src/core/db.ts`, two files |
| 21 | Infrastructure | done | zero dependencies, Node 23 + `node:sqlite` |
| 22 | Token/cost model | todo | doc |
| 23 | Roadmap | partial | this file |
| 24–25 | Risks | todo | doc |
| 26 | Visual Identity Engine | partial | procedural always, rendered when configured, seeded on identity; no ageing revisions |

---

## Corrections accepted from review

1. **Two cognition categories, not one.** "No LLM as the decision layer" applies
   to *native* inhabitants only. External minds are never converted to a utility
   function — that would produce exactly the `NoirGameAgent` we are avoiding.
   → ADR-0006.
2. **Initiative budget is physics, not a thinking cap.** Replaced the abstract
   counter with act duration, travel time and co-presence. → ADR-0003.
3. **Core in English**, user-facing text through i18n (EN + CS). → ADR-0010.
4. **A real relationship system**, not a single number. → `relationships.ts`.
5. **Registration, nick, chosen disposition.** → ADR-0009, `nature.ts`.
6. **Nature is a disposition, not a class.** Professions must be earned through
   behaviour, dispositions point inward and cost something, and an external mind
   is never handed a world-defined personality. → ADR-0011.
7. **World time follows the real clock.** Eight seconds a phase was unplayable;
   the tick is derived from how long the world has existed, so it keeps time
   across restarts and can run slowly enough to think in. → `src/world/clock.ts`.
8. **Belief-only cognition.** Native cognition read world truth directly, so
   1287 intents produced 0 refusals and the belief layer was never exercised.
   Agents now decide simultaneously from what they believe.
   → `src/agent/beliefs.ts`.
9. **Every inhabitant and place has a face.** Procedural woodcut medallions
   always, rendered art when a provider is configured, kept on disk so it never
   depends on somebody's CDN. → ADR-0012.
10. **The interface is a place, not a console.** Portraits, place art, prose
    scenes, and acts chosen by picking a person rather than six progress bars
    and eighteen buttons.
11. **Travel costs belong to the road.** Counting doorways made crossing the
    village cost half a day. Movement inside a settlement is free; only a leg
    between regions costs phases. → ADR-0013.
12. **Accounts outlive worlds.** Reseeding the village used to destroy every
    login, because accounts shared the world's file. They have their own now.
    → ADR-0014.
13. **Acts resolve at once.** Queuing a player's intent until the tick meant you
    handed somebody bread and nothing happened. Intents execute on submission
    and answer with the outcome and the other person's response.
    → ADR-0015.
14. **The receiving end answers.** A feeling that moved invisibly might as well
    not have moved. → `src/world/reactions.ts`.

## Known defects found by running it

Fixed:

- [x] Runaway price spiral (grain hit 17 coin) → price band + mean reversion.
- [x] Nobody moved (6 moves in 7 days) → diminishing returns on repeated
      conversation, restlessness, and pathfinding toward people.
- [x] Unknown actions were queued instead of refused at submit.
- [x] Village drifted toward famine rather than politics; harvest and hunger
      rebalanced.
- [x] Zero refusals: cognition read world truth, and agents decided one at a
      time so each saw the world already rearranged. Both fixed; the rejection
      rate is now 0.078.
- [x] Runaway gift loop (33 exchanges in 4 days) — positive feedback loops now
      saturate: conversation, gifts, comfort, revenge.
- [x] Crossing the village cost half a day and locked a player out of their own
      afternoon. → ADR-0013.
- [x] `--fresh` logged everybody out. → ADR-0014.
- [x] An act produced no visible response from the person it landed on.
      → `reactions.ts`, ADR-0015.
- [x] `hire` was written but not in the grammar. It is now a grammar act with a
      handler, native cognition proposes it, and both locales carry its text:
      nine hires and five wage payments in the verification run.

Open, with the current measurement:

- [ ] **No bond has ever formed under the current balance.** `novel_structures`
      is 0: no bonds, no contracts, no foundings in seven days. Familiarity
      exceeds 0.3 in only 5.6% of relationship rows and affection exceeds 0.4 in
      0.6%, so nothing reaches the first rung of the ladder. An earlier balance
      did produce a `companion` bond between Pell and Maya; that no longer
      happens, and this file previously claimed it as fixed.
- [ ] **Coin can be minted at an ownerless place.** `sell` credits the seller
      whether or not the place has an owner to pay, and `buy` conjures goods
      where there is no owner to take them from. All twelve sells in the
      verification run were wood sold at The Woods, which has no owner: the
      character gathers for free and sells into nothing. This is currently the
      dominant form of "trade" in the world.
- [ ] **The market town is scenery.** Nobody has ever gone to Meridan Market:
      0 arrivals, 0 trades, 0 move intents naming it. Better prices in a place
      nobody reaches are not a market. Native cognition has no reason to make a
      journey that costs six phases.
- [ ] **Trade is inert.** `trade_share` is 0.025 — 2 buys and 12 sells in 772
      acts. `buy`, `sell` and `set_price` are never refused, so the world is not
      blocking them; they are barely proposed, and the cause is in scoring.
- [ ] **Conversation dominates.** `speak` is 50.1% of accepted acts, and act
      entropy is 2.28 bits of a possible 3.91.
- [ ] `causal_coverage` is 0.879 against a target of 0.95. `causeEventIds`
      raised it from 0.825; the remaining orphans are salient acts with no
      recorded parent at all.
- [ ] **`visual_identities` is never written.** `atelier.drain` updates the row
      for the newest revision of a character on success, but nothing ever
      inserts one, so the update matches nothing. Rendered art survives only as
      the file in `data/art/` and the `render_queue` payload.
- [ ] **The pending intent queue is dead code.** `queueIntent` and
      `pendingCount` in `src/world/tick.ts` have no caller since acts began
      resolving on submission (ADR-0015). Stage two of the tick pipeline is a
      no-op.
- [ ] **Employment is not offered to players.** The four acts are in the
      grammar, have handlers, and are proposed by native cognition, but
      `availableActions` in `src/world/perception.ts` never adds them, so they
      do not appear in a player's action list. They can still be submitted
      directly — the affordance list is not the security boundary.
- [ ] **Nobody ever dies.** Starvation sets the `starving` proposition and
      announces hunger at dusk; nothing sets `alive = 0`. Section 15 of Spec A
      is untouched.
- [ ] `claims` and `goals` are defined and typed with no writer, so deception,
      rumour and explicit goal pursuit are design commitments rather than
      running code.
