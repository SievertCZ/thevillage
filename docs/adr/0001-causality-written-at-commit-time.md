# ADR-0001: Causality is written at commit time

Status: accepted

## Context

A world whose whole point is autonomous inhabitants has to be able to answer
"why did this happen". There are two ways to produce that answer. One is to
record the causes as the act commits, while the deciding mind still has its
reasons in hand. The other is to reconstruct the chain afterwards from the event
log, which in practice means handing the log to a language model and asking it
to explain.

The second option is worse than useless. A model asked why an event happened
will always produce an answer, and the answer will be fluent, plausible and
frequently false. It will connect the seizure of the farm to the argument at the
bakery because those two things read well together, not because one caused the
other. Once a false chain is in the record there is no way to tell it from a
true one, and the causal history — the thing that makes the world worth studying
— becomes fiction with good production values.

## Decision

Causal edges are written in the same call that writes the event. `World.emit`
takes the event and its parents together and inserts both. The parents come from
what the deciding mind actually had: the events behind the memories cited in the
intent's justification, and for bond transitions the events that produced the
qualifying feelings on both sides. Edge kinds are a closed set: `motivated_by`,
`enabled_by`, `triggered_by`, `informed_by`, `obliged_by`, `prevented_by`.

`World.why` walks those recorded edges upward and does nothing else. It does not
correlate by time or place, does not infer, and does not call a model. When no
edge was recorded it returns an empty chain, and `/api/why` returns that
emptiness as the answer.

## Consequences

The causal graph is sparse and honest rather than dense and invented. Many
events have no recorded parents, and "we do not know" is a permitted output of
the system — clients must be able to render it without filling the gap
themselves.

Every decision path that produces an act carries the cost of stating its
reasons. Native cognition does this in `decide` by attaching the memories it
recalled; external minds do it by attaching `externalReasonRefs`; anything that
attaches nothing produces an event with no parents, and that is correct.

Improving causal coverage means improving what decision paths record at the
moment of deciding. It can never mean a later pass over the event log.
