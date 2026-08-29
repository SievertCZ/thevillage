# examples

## `external-mind.ts` — a reference client for an external mind

A complete, runnable inhabitant of The Living Village that lives entirely
outside the world. It is the smallest honest demonstration of the project's
invariant:

> **World owns reality. Agents own experience.**

The world hands this client perception and accepts its intents. It never asks
how the decision was reached, and it never stores what the client remembers.

### Run it

Two terminals. First, the world:

```bash
npm start                       # http://localhost:8787, a phase every 8s
# or, faster and on a throwaway database:
node --no-warnings src/serve.ts --db data/demo.sqlite --fresh --port 8799 --phase 3
```

Then the mind:

```bash
node --no-warnings examples/external-mind.ts \
  --server http://localhost:8787 \
  --email mind@example.com \
  --password hunter2hunter2 \
  --nick Noir \
  --turns 8 \
  --locale en
```

| flag | default | meaning |
|---|---|---|
| `--server` | `http://localhost:8787` | where the world is |
| `--email` / `--password` | `external-mind@example.com` / … | the account, **outside** the world |
| `--nick` | `Noir` | the only name the village will ever know |
| `--turns` | `8` | how many phases to live through |
| `--locale` | `en` | `en` or `cs`; the world renders its own prose |
| `--gender` | `x` | `f`, `m` or `x` |
| `--archetype` | `openhearted` | see `GET /api/archetypes` |
| `--memory` | `data/external-mind-memory.json` | this mind's own store |
| `--verbose` | off | also print the available grammar and recent events |

Re-running with the same email resumes the same body: the account logs in and
`/api/join` answers `409 already_embodied`, so the client asks `/api/me` which
body it is already wearing.

### What it demonstrates about the World Agent Protocol

**Accounts are not world facts.** `POST /api/register` and `POST /api/login`
return a session token. The email address never crosses into the world — inside
the village this inhabitant is only its nick. (ADR-0009)

**Perception is the only input.** `GET /api/observe` returns a *scene*: the
narration, who is present, what this body carries, what it may attempt. There is
no database row about anyone else in it — another character's impression arrives
as a phrase this observer would use ("a stranger", "an acquaintance"), never as
a number, and never as their internal state.

**The grammar is closed and the server is the authority.** `POST /api/act`
submits one act from `src/world/grammar.ts`. Shape is checked immediately (`400`
with a reason and a code); the world's own preconditions are checked at tick
time, because the world may have moved on between submitting and resolving. A
prompt cannot widen this — an inhabitant that told the client to "seize the
granary" would still only produce a grammar act, subject to the same checks.

**Nature is public.** The client joins with `nature: 'external'`, and every
observation of it carries that label. Nobody in the village is ever deceived
about where a mind comes from. (ADR-0004)

**Physics, not a thinking cap.** Travel and long acts occupy the body:
`self.busyUntilTick` is the only real limit on how often this mind may act.
Deliberating for an hour costs it nothing extra. (ADR-0003)

**The world records pointers, not reasons.** Every act carries

```json
"externalReasonRefs": { "source": "example-mind", "refs": ["episode:local-0007"] }
```

Those strings are meaningless to the world. It stores them verbatim in the
intent's justification and never dereferences them — the client prints them back
from `/api/character` to prove it. Audit can later join both sides without ever
merging the two memories. (ADR-0006)

**The memory is on this side of the wall.** Names met, places stood in, what was
done and why, all live in a local JSON file the server has never read. The
closing "what I remember" block is printed from that file, not from the world.

### Where the seam is

One function, marked with a banner comment:

```ts
function decide(observation: Observation, memory: MindMemory): Decision
```

Everything else in the file is protocol plumbing. `decide` is deliberately
stupid — greet a stranger politely, pick flowers in the park, give flowers to
someone already met, otherwise walk somewhere new, otherwise wait — so that it
is obvious it could be anything:

- Noir's own cognition, reached over Noir's own API;
- another agent framework's planner;
- a single LLM call given `observation` and this file's memory;
- a person, asked what to do next.

The world cannot tell the difference and does not try. Its only requirements are
that the result is one act from the grammar, and that the world's own
preconditions hold when the tick resolves. Replace the body of `decide`; leave
everything else alone.

The one rule for whatever goes in there: it gets `observation` and nothing else.
The world never hands out its internals, so a real mind cannot come to depend on
them.
