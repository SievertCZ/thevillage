# ADR-0010: Core in English, interface localised

Status: accepted

## Context

The project is written by a Czech-speaking author for a world whose first two
audiences read Czech and English. Two failure modes were available. Writing the
engine in Czech makes every identifier, every type name and every comment a
barrier to anyone else reading the code, and mixes two languages inside single
expressions. Writing rendered English sentences into the event log makes the
simulation monolingual forever: adding a language would mean touching the
engine, and translating a past event would mean rewriting history, which
ADR-0005 forbids.

## Decision

All identifiers, type names, table and column names, and comments in the engine
are English. This is the project's working language for code regardless of who
is writing it.

The simulation stores no rendered prose. An event, a memory, a narration line
and an action hint are each a translation key plus a parameter map —
`LocalizedText` in the type layer, `text_key` and `text_params` in the schema.
Nested keys such as `good.bread`, `office.bailiff`, `phase.dawn`, `bond.spouse`
and `imp.stranger` resolve before the outer template, so a parameter can itself
be localised.

Rendering happens at the edge. `t(locale, key, params)` in `src/i18n/` is the
only place a string is produced, unknown keys fall back to the default locale
and then to the key itself, and `missingKeys()` reports gaps so translations
cannot silently rot. English and Czech ship. Locale is chosen per request via
`?locale=`, so two clients can watch the same world in different languages.

Proper nouns are not translated: personal names and place names are stored as
written and pass through as parameters.

## Consequences

Adding a language is adding a dictionary. No engine file changes, and every
event ever recorded — including events from before the language existed —
renders in it immediately, because the record is a key and not a sentence.

Every new act, event or memory must define its key in both dictionaries.
Forgetting to do so is visible: the key renders as itself, and `missingKeys()`
lists it.

`src/core/util.ts` still carries its original Czech comments, which predate this
decision and have not been translated. The code around them is English, and the
decision holds for everything written since.
