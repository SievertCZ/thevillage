# ADR-0005: History is never deleted

Status: accepted

## Context

Two pressures push toward deleting things. Memory tables grow without bound and
the obvious housekeeping is to drop old, low-salience rows. And a simulation
that gets something wrong invites a cleanup pass that removes the bad rows so
the world looks consistent again.

Both destroy the property the world exists to have. If a memory can be deleted,
"why does she still not trust him" can become unanswerable at exactly the moment
someone asks it, because the event the feeling points at is gone. If events can
be rewritten, the causal graph is no longer a record of what happened; it is a
record of what the last cleanup thought should have happened.

Forgetting is also not the same thing as deleting. People do not lose memories,
they lose access to them: an old grievance stops surfacing without ever having
stopped existing, and something can bring it back.

## Decision

`events` is append-only. Nothing updates or deletes a row; corrections are new
events. Causal edges are inserted once and never revised.

Memories fade rather than disappear. `memories.faded` marks a memory as no
longer surfacing in recall — `recallAbout` filters on it — while the row, its
salience, its emotion and its link to the originating event all remain.

Bonds end by being closed, not removed: `endBond` sets `until` to the tick it
ended, so a marriage that ended is still a marriage that happened, and the
intimacy ladder can see what came before.

An erroneous record is superseded by a later one that says so, with a reason. It
is never edited away.

## Consequences

The database grows monotonically with world age. That is accepted: this is one
experimental world in one SQLite file, and the whole file being handable to a
colleague and inspectable with ordinary tools is worth more than the disk.

Queries that walk history must filter deliberately — `faded = 0` for recall,
`until IS NULL` for live bonds — rather than assuming the table contains only
current facts. Every such query in the codebase does.

Fading becomes a tunable rather than a destructive operation, and a faded memory
can in principle be brought back by something that makes it salient again.
Nothing implements that yet, but the data supports it, which it would not if the
row had been deleted.
