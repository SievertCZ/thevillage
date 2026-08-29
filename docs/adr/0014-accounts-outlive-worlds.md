# ADR-0014: Accounts outlive worlds

Status: accepted

## Context

ADR-0009 established that an account is not a world object: an email address is
never a world fact, and the only link between the two is one nullable column,
`characters.account_id`, pointing outward. That decision was about privacy, and
it was correct as far as it went. It left the two things living in the same
SQLite file.

The consequence was found the hard way. A world is meant to be disposable —
`--fresh` deletes `data/world.sqlite` and reseeds, and during development that
happens several times an hour. Every one of those reseeds also deleted the
`accounts` and `sessions` tables, so everybody who had signed up was silently
logged out and their registration was gone. Nothing warned about it, because
from the schema's point of view nothing had gone wrong: the file was wiped
exactly as asked.

Separation in the schema is not separation in practice. Two things that share a
lifecycle are one thing, whatever the table diagram says.

## Decision

Accounts and sessions live in their own file. `openAccountsDb` opens
`data/accounts.sqlite` with its own schema — `accounts` and `sessions`, nothing
else — and `openDb` opens `data/world.sqlite` with everything that is world
state. `src/serve.ts` opens both, applies `--fresh` only to the world, and hands
the accounts handle to the adapter as `ServerOptions.accounts`. The adapter
keeps the two apart at every call site: `auth.ts` is given the accounts
database, the engine is given the world's, and nothing in `src/world` or
`src/agent` has ever been passed the accounts handle.

A world is disposable. An account is not. Wiping a village must never cost
anybody their login.

## Consequences

The village can be reseeded as often as the experiment needs, and people who
have registered stay registered. What they lose is their body, which is honest:
the character was world state and the world is gone.

The two files can be handled differently and should be. The world file can be
committed to a scratch directory, handed to a colleague, replayed or thrown
away. The accounts file holds personal data, is the only place in the system
that does, and is the only thing that needs backing up.

`resolveCharacter` still bridges the gap on every request: the session token
resolves to an account in one database and then to a living character in the
other. When a world is reseeded that second lookup simply returns nothing, and
the account is offered a fresh join rather than an error.

A world and its accounts can now drift apart — a character row may name an
account that the accounts file no longer holds. The adapter treats that as "not
embodied" rather than trusting the stale id, and no code path reads an account
row on the strength of a world row alone.
