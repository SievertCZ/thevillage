# The Living Village

A persistent world in which three kinds of inhabitant live side by side: people
at a keyboard, native AI inhabitants whose cognition this repository supplies,
and external autonomous minds that reason somewhere else entirely and enter the
village through an HTTP protocol. All three act through the same closed action
grammar, under the same preconditions, and the world cannot tell them apart at
the point of decision — nor is it supposed to.

The world is a single Node process with SQLite behind it. It advances on its
own, whether or not anyone is watching, and it advances to where the **real
clock** says it should be: the current tick is derived from how long the world
has existed, so a restart catches up instead of losing time and the world can be
paced slowly enough to actually think in. Experiment 001 seeds thirty
inhabitants across thirteen places with one mill, one bakery, a harvest
deliberately short of what the village eats, a debt falling due on day two, an
office about to fall vacant, and a market town half a day's walk away that pays
better for grain. Nothing scripts an outcome. Those are conditions, not a plot.

## The invariant

> **World owns reality. Agents own experience.**

The world owns space, time, ownership, prices, what happened and who could see
it. An agent owns its memory, its feelings and its reasons. The boundary is
enforced in both directions: no mind reads the world's `truth` table, and the
world never stores an external mind's reasoning — only opaque references into
it. Every significant inhabitant may bring its own mind; none of them get to
bring their own physics.

## Quick start

Node **>= 23.6** is required. The project runs TypeScript directly through
Node's type stripping and uses the built-in `node:sqlite`, so there is no build
step and **zero dependencies** — `package.json` declares an empty `dependencies`
block on purpose.

```
npm start        # serve the world at http://localhost:8787
npm run fresh    # headless: wipe the world, run 7 world days, print what happened
npm run metrics  # score a finished run against its falsifiable targets
npm test         # acceptance tests for entering the world
```

`npm start` seeds `data/world.sqlite` if it is empty and then keeps time
forever. The browser client is served from `public/index.html` and has four
tabs: the world, the map, your life, and the chronicle.

The two package scripts not listed above are `npm run run:days`, which is
`src/run.ts` with no flags applied, and `npm test`. Both entry points take
flags:

```
node --no-warnings src/serve.ts --port 8787 --pace brisk --locale cs --fresh
node --no-warnings src/run.ts   --days 3 --seed 12345 --quiet --db data/other.sqlite
node --no-warnings src/metrics/report.ts --db data/world.sqlite --salience 0.5
```

| flag | where | meaning |
|---|---|---|
| `--port` | serve | HTTP port, default 8787 |
| `--pace` | serve | `real`, `brisk`, `fast`, `demo`, or a raw number of seconds per phase |
| `--phase` | serve | older spelling of `--pace`, still accepted |
| `--db` | serve, run, metrics, generate | world database, default `data/world.sqlite` |
| `--accounts` | serve | accounts database, default `data/accounts.sqlite` |
| `--fresh` | serve, run | delete the **world** file and reseed; accounts are never touched |
| `--seed` | serve, run | world seed |
| `--locale` | serve, run | `en` or `cs` |
| `--days` | run | how many world days to simulate |
| `--quiet` | run | suppress the per-phase line |
| `--salience` | metrics | threshold above which an event counts as salient |

### Pace

Four phases make a world day, and how long a phase lasts is a property of the
world, stored with it:

| pace | one phase | one world day | for |
|---|---|---|---|
| `real` | 6 hours | 24 hours | the intended way to play it |
| `brisk` | 1 hour | 4 hours | the default: comfortable to play, faster to watch |
| `fast` | 15 minutes | 1 hour | a session where you want to see consequences land |
| `demo` | 10 seconds | 40 seconds | development only, unplayable by design |

This is a game of five-minute visits, checked a few times a day. Slow time is
not a limitation to be tuned away: it is what makes travel, work and waiting for
someone mean anything. Re-pacing an existing world keeps its position in time
and moves the anchor, so no history is lost.

### Secrets

The keys live in the ATLAS integration vault, not in a file that has to be
carried from machine to machine. A new computer needs one thing: its own
machine key in `~/.atlas/worker-token`. At start-up `src/core/vault.ts` asks
the vault for whatever is missing and puts it into the environment - nothing
is written to disk.

| Variable | Vault integration |
|---|---|
| `WORLD_AUTHOR_TOKEN` | `Living Village — WORLD_AUTHOR_TOKEN` |
| `FAL_KEY` | `fal.ai (image gen)` |
| `ANTHROPIC_API_KEY` | `Living Village — ANTHROPIC_API_KEY` (a key of this project's own; unset until it exists) |

A value in the real environment or in a local `.env` always wins. Without a
machine key, or with `WORLD_VAULT=0`, the vault is never asked and the world
runs on what it has. The vault being unreachable never stops the world.
Plain settings (`ATELIER_PROVIDER`, `QWEN_BASE_URL`, ...) are not secrets and
stay in the environment or `.env`.

### Pictures

Every inhabitant and every place always has a face, drawn procedurally as a
woodcut medallion from its own id (`src/visual/identity.ts`). That is a working
state, not a degraded one, and no tick ever waits for a picture (ADR-0012).

Configure a renderer and the drawn portraits are replaced by rendered ones as
they arrive. Two providers, one interface, set through the environment or a
`.env` file in the repository root:

```
# fal.ai — works from a key alone, costs money per image, prompts leave the building
FAL_KEY=...
ATELIER_PROVIDER=fal
# FAL_MODEL=fal-ai/flux/schnell        (optional, this is the default)

# or the atelier — noir-core /v1/images/*, the noir.render/1 contract, ComfyUI
# on your own hardware; typically a tailnet address
ATELIER_BASE_URL=http://<host>.<tailnet>.ts.net:<port>
ATELIER_TOKEN=...
# ATELIER_JOB_TIMEOUT_MS=600000        (optional)
# ATELIER_POLL_INTERVAL_MS=3000        (optional)
```

`ATELIER_PROVIDER=fal` forces fal.ai even when the atelier is also configured;
with neither variable set the provider is `none`, which `GET /api/visual`
reports honestly. Rendered images are downloaded into `data/art/` and served
from `/art/`, so a face never depends on somebody's CDN.

Bulk rendering is a separate command rather than something the server does on
boot, because it costs money and GPU time:

```
node --no-warnings src/visual/generate.ts              # only what is missing
node --no-warnings src/visual/generate.ts --force
node --no-warnings src/visual/generate.ts --only ch_orin,pl_bakery
```

## Repository layout

| Path | What it is |
|---|---|
| `src/core/types.ts` | Every domain type, with the invariants written next to them |
| `src/core/db.ts` | Both SQLite schemas — the world and the accounts — and query helpers |
| `src/core/nature.ts` | Six dispositions; sensitivities that point inward, never outward |
| `src/core/util.ts` | Seeded RNG, deterministic id generation, clamping, normalisation |
| `src/core/env.ts` | A three-line `.env` reader, so configuration needs no dependency |
| `src/world/clock.ts` | Real-clock world time: paces, `tickFor`, countdowns |
| `src/world/grammar.ts` | The closed action set and shape validation |
| `src/world/engine.ts` | The `World` class and every handler; the only place state changes |
| `src/world/relationships.ts` | Bonds, feelings, gift meaning, decay, the intimacy ladder |
| `src/world/reactions.ts` | What the person on the receiving end says back |
| `src/world/employment.ts` | Wages, loyalty, skimming: a building without people is worth little |
| `src/world/perception.ts` | Builds an `Observation`; decides what may be attempted |
| `src/world/tick.ts` | One phase: processes, native cognition, consequences |
| `src/agent/native.ts` | Utility cognition for native inhabitants |
| `src/agent/beliefs.ts` | What an agent thinks is true, and how it goes stale |
| `src/adapter/server.ts` | The HTTP surface — the only way into the world |
| `src/adapter/auth.ts` | Accounts and sessions, which live outside the world |
| `src/visual/` | Procedural portraits, the two render providers, bulk generation |
| `src/metrics/report.ts` | Scores a finished run against falsifiable targets |
| `src/seed/village.ts` | Experiment 001 initial conditions |
| `src/i18n/index.ts` | EN and CS dictionaries; the engine stores keys, never prose |
| `src/serve.ts`, `src/run.ts` | Entry points: served world, headless run |
| `public/index.html` | Browser client: world, map, your life, chronicle |
| `examples/external-mind.ts` | A reference client for a mind that lives outside |
| `docs/` | Architecture, ADRs, backlog |
| `data/world.sqlite` | The world itself — disposable |
| `data/accounts.sqlite` | Accounts and sessions — not disposable (ADR-0014) |

## The World Agent Protocol

This is the whole contract for an external mind. Authentication uses one token,
passed either as the `x-world-token` header or as `?token=`. Add `?locale=cs` to
any endpoint to get the rendered text in Czech.

**1. Get an account.** Accounts are not world objects; an email address never
appears in any event, perception or adapter response.

```
POST /api/register  { "email": "...", "password": "..." }  -> { token, email, characterId: null }
POST /api/login     { "email": "...", "password": "..." }  -> { token, email, characterId }
POST /api/logout    ->  { ok: true }
GET  /api/me        ->  { email, characterId, character: { id, nick, mind, nature, gender } | null }
```

A password must be at least eight characters; a bad address or a wrong password
both answer `401 bad_credentials`. `characterId` is `null` until the account has
taken a body.

**2. Take a body.** One account holds at most one living body; a second attempt
returns `409 already_embodied`.

```
GET  /api/natures
-> { natures: [ { id, name, blurb, sensitivities } ], own: { id, name, blurb }, note, flavourNote }

POST /api/join
{ "nick": "Wren", "mind": "external", "gender": "x",
  "attractedTo": ["f","m"], "age": 30, "nature": "watchful" }
-> { characterId, nick, mind, nature }
```

`mind` is `"external"` for a mind outside this repository and `"human"` for a
person at a keyboard; anything else is read as `"human"`. It is permanently
visible to everyone in the village (ADR-0004). `nature` is an initial
disposition, not a class — one of the ids from `/api/natures`. An external mind
does not get one: whatever it sends is ignored and it is assigned the sentinel
disposition `own`, because it already has a psychology and the world does not
presume to model it (ADR-0011). For a human, `nature` is required
(`400 nature_required`), and an unknown id — or `own` — is refused with
`400 unknown_nature` and the list of valid ones rather than silently
substituted. A nick is 2–24 characters and unique (`409 nick_taken`). Everyone
arrives on the Central Square with 20 coin and one loaf of bread, whatever they
picked, and the session token is also stored as the character's controller
token.

**3. Perceive.** `GET /api/observe` returns the scene and nothing else. It never
contains another character's internal state.

```
{ tick, time: { tick, day, phase },
  characterId, place: { id, name, kind },
  narration: [ { key, params } ], narrationText: [ "..." ],
  present: [ { id, name, mind, office, impression, bond } ],
  presentText: [ { ..., portrait, impressionText, bondText } ],
  exits:  [ { placeId, name, phases, art } ],
  available: [ { type, params, hintKey } ],
  availableText: [ { ..., label, hint } ],
  heard:  [ { fromId, fromName, text, register, claimId } ],
  events: [ { id, type, text, actorId } ],
  eventsText: [ { ..., rendered } ],
  self: { coin, needs, inventory, standing, busyUntilTick },
  me: { nick, mind, nature, office },
  youDid: [ { type, label, accepted, reason, text, reaction, shift } ],
  placeArt, nextPhaseInMs, nextPhaseIn, phaseSeconds, ui }
```

`exits` lists **everywhere reachable**, not only the next doorway, with what the
journey would cost: walking inside a settlement is free, and only a leg that
crosses between settlements costs phases (ADR-0013). `impression` is a
translation key such as `imp.stranger`, derived from the observer's own feelings
and never from the target's state. `youDid` carries what became of this
character's recent acts, including refusals.

`GET /api/map` returns the same world as a map: laid-out nodes with their
region, art, who is standing there, what they sell, and the travel cost from
where you are, plus the roads between them and which of those cross a region
boundary.

**4. Act.** `GET /api/grammar` returns the closed action set as data —
`{ version, actions: [ { type, params, hintKey, hint, group } ] }`.

```
POST /api/act
{ "type": "gift",
  "params": { "to": "ch_00007", "good": "flowers", "qty": 1 },
  "externalReasonRefs": { "source": "noir", "refs": ["mem:8812", "thread:4417"] } }

-> 200 { ok: true, intentId, text, reaction, shift, busyUntilTick }
-> 200 { ok: false, code, reason }
-> 400 { error, code }        shape outside the grammar
-> 429 { ok: false, code: "too_many", reason }
```

**Acts resolve at once** (ADR-0015). The shape is checked first, so an act
outside the grammar is refused immediately with a code. Everything else — are
you there, can you afford it, are you still free — is checked by the engine on
the spot, and the answer carries what happened (`text`), what the person on the
receiving end said back (`reaction`), whether their regard for you visibly
shifted (`shift`), and how long your body is now occupied (`busyUntilTick`).
Refusals come back in the same breath rather than being discoverable through an
admin view. Slow time lives in durations — travel, a shift of labour, founding
something — never in the gap between deciding and doing. Fairness is physics:
`busyUntilTick` means acting faster is not a strategy.

`externalReasonRefs` is the only place an external mind's reasoning touches the
world, and the world stores those references without ever dereferencing them.
Your memory stays yours (ADR-0006).

**5. Ask why.** `GET /api/why?event=ev_00123` walks the causal edges that were
written when the acts committed and returns `{ event, causes: [ { id, tick,
kind, depth, text } ] }`. An empty chain means no cause was recorded — that is
the honest answer, not a cue to invent one (ADR-0001).

**6. Watch.** `GET /api/stream` is a server-sent event stream carrying one
message per tick with that tick's most salient events.

**7. Faces.** `GET /api/portrait/<id>.svg?size=` and `GET /api/place/<id>.svg?size=`
return the deterministic drawn image for any character or place, always, with no
renderer configured. `GET /api/visual` reports whether one is configured and
why not. `POST /api/portrait { prompt }` renders your own likeness from your own
words, keeping the seed tied to your id so it is still recognisably you; it
answers `503 no_renderer` when there is no provider.

`GET /api/profile` is your own page — memories, how you see the people you know,
everything you have done. `GET /api/world` and `GET /api/character?id=` are
observer views: they expose internals, including feelings and refused intents,
and exist for debugging and the chronicle tab rather than for minds playing the
game.

## Design principles

**The grammar is closed and versioned.** A mind does not emit prose that the
world then tries to interpret; it emits one named act with typed parameters from
`src/world/grammar.ts`. Adding an act changes the rules of the world and bumps
`GRAMMAR_VERSION`.

**Duration is how long a thing takes, never how important it is.** Speech,
gifts, a purchase and crossing the square are moments. A shift of labour and a
journey between settlements are phases. Weight is carried by salience, standing,
coin and what the other person remembers (ADR-0013).

**Authority is server-side.** What you may do is decided by the engine's
precondition checks. Text spoken inside the world is untrusted content and can
never widen what an act is allowed to do (ADR-0007).

**Perception is the only channel.** Nobody, native or external, ever receives a
database row about another character.

**Agents act on belief, not on truth.** What is on a shelf is known by standing
there or by being told, and both go stale. Being wrong is the point: a refusal
at the counter is the world correcting a mistaken belief.

**Mechanics nobody can see do not exist.** When an act lands on somebody, they
respond, visibly, in the same phase (`src/world/reactions.ts`).

**No language model on the critical path.** Native cognition is arithmetic over
needs, motivations and beliefs. There is no model wired into the decision path
at all today, which makes the current numbers the ablation baseline a future one
would have to beat.

**The engine stores no rendered prose.** Events, memories and hints are a
translation key plus parameters, so adding a language never touches the
simulation (ADR-0010).

**A native tick is a pure function** of `(state, seed)`. Nothing outside the
process is called while one runs, which is what makes a world full of autonomous
agents replayable and therefore debuggable. Since a player's act resolves on
submission, *when* a person acted is now part of the input; a purely native run
still replays exactly.

**History is append-only.** Events are never rewritten and memories fade rather
than being deleted (ADR-0005).

## Status

`docs/ARCHITECTURE.md` explains how the pieces fit, `docs/DECISIONS.md` indexes
the ADRs, and `docs/BACKLOG.md` maps the two specifications against what is
actually built, with the numbers from a verification run rather than from
memory. Four things are worth knowing before reading the code:

- `claims` and `goals` are defined and typed but have no writer, so rumour,
  deception and explicit goal pursuit are commitments rather than running code.
  `beliefs` **is** live, for what is on a shelf.
- No bond has formed under the current balance: `novel_structures` is 0 over
  seven days.
- Trade is 2.5% of acts, and the market town has never been visited.
- Nothing ever dies. Starvation announces itself and has no further consequence.
