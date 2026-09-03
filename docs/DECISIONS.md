# Decisions

Architecture decision records for The Living Village. Each one is referenced
from the code it governs. A decision is superseded, never deleted.

| # | Decision | Status | Governs |
|---|---|---|---|
| [0001](adr/0001-causality-written-at-commit-time.md) | Causality is written at commit time | accepted | `causal_edges`, `World.emit`, `World.why`, `/api/why` |
| [0002](adr/0002-truth-versus-belief.md) | Truth and belief are separate tables | accepted | `truth`, `beliefs`, `propositions`, `src/agent/beliefs.ts` |
| [0003](adr/0003-attention-is-physics.md) | Attention is physics, not a thinking cap | accepted | act duration, `busyUntilTick`, co-presence, `intentQuota` |
| [0004](adr/0004-nature-is-always-public.md) | An inhabitant's nature is always public | accepted | `Character.mind`, `Observation.present` |
| [0005](adr/0005-history-is-never-deleted.md) | History is never deleted | accepted | `events`, `memories.faded`, `bonds.until` |
| [0006](adr/0006-external-minds-keep-their-own-cognition.md) | External minds keep their own cognition | accepted | `Justification.externalReasonRefs`, `/api/act` |
| [0007](adr/0007-authority-is-server-side.md) | Authority is server-side | accepted | `execute` preconditions, `availableActions`, `/api/act` |
| [0008](adr/0008-prices-live-in-a-band.md) | Prices live in a band | accepted | `prices.reference`, `World.setPrice`, price drift |
| [0009](adr/0009-accounts-live-outside-the-world.md) | Accounts live outside the world | accepted | `accounts`, `sessions`, `src/adapter/auth.ts` |
| [0010](adr/0010-core-in-english-ui-localised.md) | Core in English, interface localised | accepted | all identifiers, `LocalizedText`, `src/i18n/` |
| [0011](adr/0011-nature-is-a-disposition-not-a-class.md) | Nature is a disposition, not a class | accepted | `src/core/nature.ts`, `characters.mind` vs `characters.nature` |
| [0012](adr/0012-pictures-never-block-the-world.md) | Pictures never block the world | accepted | `src/visual/`, `render_queue`, `data/art/` |
| [0013](adr/0013-travel-costs-belong-to-the-road.md) | Travel costs belong to the road | accepted | `places.region`, `World.pathTo`, `move`, `ActionDef.duration` |
| [0014](adr/0014-accounts-outlive-worlds.md) | Accounts outlive worlds | accepted | `openAccountsDb`, `data/accounts.sqlite`, `--fresh` |
| [0015](adr/0015-acts-resolve-at-once.md) | Acts resolve at once | accepted | `/api/act`, `busyUntilTick`, `intentQuota`, `src/world/reactions.ts` |
| [0016](adr/0016-a-social-causality-simulation.md) | The Living Village is a social-causality simulation | accepted | the shape of every feature; `goals`, `claims`, `beliefs`, `relationships`, the LLM boundary |
| [0017](adr/0017-the-player-never-learns-the-verb-catalogue.md) | The player never needs to learn the verb catalogue | **proposed** | `public/index.html`, `availableActions`, `availableText`, every `hintKey` |
| [0018](adr/0018-the-common-purse-buys-in.md) | The common purse buys in, and a purse follows standing | accepted | `parishBuysIn`, `startingPurse`, the `lend` candidate, `meat` price rows; acceptance = 15-25 unattended years |

ADR-0004 was written before the field it governs was renamed. What it calls an
inhabitant's "nature" is the field now called `mind` (`native | human |
external`); the word `nature` was taken over by the disposition in ADR-0011. The
decision itself is unchanged: who supplies an inhabitant's cognition is public,
always.
