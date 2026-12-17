# ADR-0017 — The player never needs to learn the verb catalogue

- **Status:** proposed · **Date:** 2026-09-01 · **Proposed by:** Jan Zítko
- **Governs:** `public/index.html`, `availableActions` in `src/world/perception.ts`,
  `availableText` in `src/adapter/server.ts`, every `hintKey` in `src/i18n/`
- **Depends on:** [ADR-0007](0007-authority-is-server-side.md) (authority is server-side),
  [ADR-0016](0016-a-social-causality-simulation.md)

## Decision

> **The player should never need to understand the verb catalogue to play the game.**

The engine may have sixty-three verbs. The player need not know that any of them exist.

What a player sees is a situation and the attitudes they could take toward it:

    Pell begs you not to speak of him in front of Mara.
    He seems nervous.
    Promise your silence · Refuse · Ask why

`promise`, `respond` and `ask_about` live underneath that, and are never the thing the player
reads. This is the translation layer between a simulation that has become genuinely rich and a
game somebody can sink into.

## Context

The interface today shows its API surface. Sixteen person-verbs can face a player beside one
person — reproduced by running `availableActions` against a real world, with a ceiling near
twenty-one — and `openWho()` draws every one of them, uncapped, as a flat list: greet, ask about,
comfort, promise, threaten, give, gift, lend, show interest, respond, teach, bribe, ask for work,
pass on, accuse, support. Beside a woman the player loves, this includes *threaten* and *accuse*.

The owner's words on seeing it: *the game is showing me its API surface. I stop talking to a
person and start operating a system.*

Two further facts make this a decision rather than a preference. The affordance list **is not the
security boundary** — ADR-0007 puts authority in `execute`'s preconditions, and `/api/act` never
consults `available` — so narrowing what is *shown* costs nothing and forbids nothing. And the
pattern already exists in the codebase, once, and works: `nextRung` offers only the rung that is
actually next and greys one that is merely waiting, with its reason. Generalising that one pattern
is the whole of this decision.

## Consequences

- The action list becomes three levels: **contextual replies** to what just happened, then
  **natural conversation** drawn from what the player knows, then **More…** for everything else
  that is legal. Nothing is removed; things stop arriving all at once.
- Every offered act carries its **human consequence**, never its arithmetic. *"A public accusation
  can seriously damage their standing; without evidence or witnesses it may turn on you"* — never
  *−12 standing*. Roughly two thirds of today's `hintKey` strings describe the mechanic instead of
  the consequence (`act.threaten` reads *"raises fear, destroys affection"*, naming two of the
  seven relationship dimensions) and are to be rewritten as they are touched.
- An act that is real but not takeable **yet** is shown, greyed, with its reason — the pattern
  already carried by `blocked` / `blockedReasonKey`. An act that is simply not available stays off
  the board: a list of everything the grammar can do is an API surface, not a room.
- **Free text is a first-class input, not a fallback.** Nine free-text params exist in the grammar
  and two ever reach a model. The main mechanism is language; the buttons are inspiration.
- This binds the interface only. It **must not** narrow what a native or external mind may reach
  (ADR-0016, invariant 4): `/api/grammar` continues to serve all sixty-three verbs, and the player
  keeps every act the world allows — they simply stop being asked to read a catalogue to find it.

## Status note

Proposed, not accepted: stated by the owner as an invariant he would put in an ADR, and recorded
here so it is not lost. It becomes `accepted` on his word.
