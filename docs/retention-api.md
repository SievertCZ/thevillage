# Retention API — the return experience, the arc, and anticipation

Server-side surfaces for the "While you were away" client rebuild.
Implementation: `src/adapter/retention.ts` (all logic), wired in
`src/adapter/server.ts`. Read-only over world tables except one side table of
its own. Zero deps, no LLM calls — every endpoint answers in milliseconds.

All three endpoints require an embodied character (session token or controller
token, same resolution as `/api/observe`) and honour `?locale=en|cs`. Every
human-readable string goes through `t()`; each response also carries the
standard `ui` string map.

## Last seen

Stored in a side table created by the adapter itself (never a schema change to
`characters`):

```sql
CREATE TABLE IF NOT EXISTS player_last_seen (
  character_id   TEXT PRIMARY KEY,
  last_seen_tick INTEGER NOT NULL,
  seen_at_ms     INTEGER NOT NULL DEFAULT 0
);
```

`last_seen_tick` moves forward on every successful `GET /api/observe` —
looking at the world is what "seen" means. **A returning client must call
`/api/since` before its first observe of the session**, otherwise the observe
resets the window and the digest comes back empty.

## GET /api/since — the away digest

Everything notable since the player's last look, pre-ranked and capped
(12 / 10 / 6 per section, 24 total — a digest, not a log). With no recorded
last-seen the lookback is one week (28 phases), never forever
(`firstVisit: true` in that case).

Three kinds of item, merged and ranked by salience (things done TO you get a
+0.15 boost, world colour a −0.05 handicap):

- `toYou` — what was done to the player, straight from the `towardYou`
  perception machinery (`src/world/perception.ts`), including its
  "third time this week" pattern lines. Near-identical rows are collapsed:
  one line per person per kind of act, with `times` counting the copies.
  **Thefts stay anonymous** — the event text says "someone", so the digest
  ships no thief portrait or id (the crimes system decides if the victim ever
  learns the hand behind it).
- `people` — public events only (the belief wall is absolute) about people the
  player knows: own relationship row with `familiarity > 0.2`. Types:
  births, deaths, public bonds (marriage/betrothal…), conscription, returns
  from war, public illness/recovery, slaughter, inheritance. Private bonds and
  unannounced pregnancies never appear.
- `world` — headlines: war news, levy, hail, murrain, sky, season turning
  (`Sown`/`FieldsShut`), public works, estate sharing. One per type, the most
  recent.

Bond events are emitted by the engine with empty name params, so the digest
renders them itself from the event row via the new `bondNews.*` keys.

Sample (en):

```json
{
  "sinceTick": 180, "sinceDay": 46, "firstVisit": false,
  "awayPhases": 21, "awayDays": 5,
  "now": { "tick": 201, "day": 51, "phase": "noon" },
  "title": "While you were away",
  "empty": null,
  "counts": { "toYou": 5, "people": 3, "world": 2 },
  "items": [
    { "kind": "toYou", "id": "ev_003mc", "type": "Gifted", "day": 49,
      "salience": 0.75, "moment": false, "portrait": "/art/ch_m02.jpg",
      "text": "Kirr Dala offers Mara Teln flowers.",
      "byId": "ch_m02", "by": "Kirr Dala", "times": 2,
      "pattern": "That is the 3th time from Kirr Dala this week." },
    { "kind": "people", "id": "ev_00xyz", "type": "Died", "day": 51,
      "salience": 1, "moment": true, "portrait": "/art/ch_m15.jpg",
      "text": "Fenn Ryse has died of hunger, 7 days after the last meal." },
    { "kind": "world", "id": "ev_003kx", "type": "Sown", "day": 45,
      "salience": 0.6, "moment": false, "portrait": null,
      "text": "The fields are sown for the year: 700 sacks standing." }
  ],
  "ui": { "...": "standard string map" }
}
```

Czech (`?locale=cs`): `"title": "Zatímco jsi byl(a) pryč"`, item texts e.g.
`"Fenn Ryse zemřel(a) hlady, 7 dní po posledním jídle."`,
`"empty": "Vesnice šla tiše dál. Nic, co by se tě týkalo."`.

## GET /api/arc — your story so far

The player's own record; the privacy wall does not apply to yourself.

- `caste` — from `casteOf`/`whatTheNextRungNeeds`/`CASTE_FLOOR`
  (`src/world/caste.ts`): rank, key, localised name, standing, ceiling,
  `progress` 0..1 toward the next floor in coin, and `next` with `coinShort`,
  `needsProperty` and a rendered sentence (`arc.nextRung*` / `arc.atTop`).
- `trades` — `tradesOf` with shifts and skill, localised via new `trade.*`
  keys; `calling` from `callingOf` (`arc.calling` / `arc.noCalling`).
- `relationships` — top 8 by interactions: name, portrait, met count,
  impression phrase, public bond (or null), and the intimacy `rung` reached
  (`rungState` — shared history the player lived through).
- `children` — `childrenOf` with portraits.
- `property` — places owned, with `level`, `hectares`, art.
- `firsts` — earliest occurrence each of: first shift worked, first harvest
  (`Gathered`), first sale, first hiring (either side), first kiss (`Kissed`),
  marriage (first `spouse` bond), first child (first `parent` bond); each as
  `{key, day, text}`, sorted by day.

Sample (en, abridged):

```json
{
  "id": "ch_p0002", "nick": "Retka", "day": 46, "title": "Your story so far",
  "caste": {
    "rank": 1, "key": "caste.labourer", "name": "day-labourer",
    "standing": 0, "ceiling": 3, "progress": 1,
    "next": { "rank": 2, "key": "caste.cottager", "name": "cottager",
      "coinShort": 0, "needsProperty": true,
      "text": "To be counted cottager: land or an establishment of your own." }
  },
  "trades": [ { "trade": "field", "name": "field hand", "shifts": 7, "skill": 0.11 } ],
  "calling": { "text": "No trade yet that anyone would name you by." },
  "relationships": [
    { "id": "ch_m02", "name": "Kirr Dala", "portrait": "/art/ch_m02.jpg",
      "met": 52, "impression": "someone who is always about",
      "bond": null, "bondKind": null, "rung": "court" }
  ],
  "children": [], "property": [ { "id": "pl_bakery", "name": "The Bakery",
    "kind": "bakery", "level": 1, "hectares": 0, "art": "/art/pl_bakery.jpg" } ],
  "firsts": [ { "key": "first.shift", "day": 1,
    "text": "Your first shift of work, day 1." } ]
}
```

Czech: `"title": "Tvůj příběh"`, `"name": "nádeník"`,
`"text": "Aby tě měli za: chalupník — chce to vlastní půdu nebo živnost."`.

## GET /api/coming — anticipation

Each item is `{ key, params, atTick|null, day|null, text }`, sorted soonest
first (undated states last):

- season turn — `coming.winterComes` / `coming.springComes` with `phases`,
  dated (`seasonAt`, `phasesUntilGrowing`); also a top-level `season` block
  `{season, phasesUntilTurn, turnsAtTick}`.
- sky — `coming.skyBrooding`, undated, only while the `sky` table broods.
- own journey — `coming.travel` with the destination, dated at arrival
  (`busyUntilTick + 1`).
- child on the way — `coming.childDue` (own pregnancy, dated at `dueTick`);
  `coming.childDueSpouse` for a spouse/betrothed **only** when the pregnancy
  is publicly known, visibly showing, or fathered by the player. Nobody
  else's pregnancy ever appears.
- war — `coming.war` while `warIntensity > 0.05` (undated); `coming.return`
  when the player themself is away with the levy.
- commissions — `coming.commission` for each open commission at the player's
  location, with shifts remaining and the wage.

Sample (en):

```json
{
  "now": { "tick": 21, "day": 6, "phase": "noon" },
  "season": { "season": "growing", "phasesUntilTurn": 23, "turnsAtTick": 44 },
  "title": "What is coming",
  "items": [
    { "key": "coming.travel", "params": { "place": "Meridan Market" },
      "atTick": 25, "day": 7, "text": "You are on the road to Meridan Market." },
    { "key": "coming.winterComes", "params": { "phases": 23 },
      "atTick": 44, "day": 12, "text": "Winter shuts the fields in 23 phase(s)." }
  ]
}
```

Czech: `[ "Jsi na cestě do Meridan Market.", "Zima zavře pole za 23 fází." ]`.

## Moment flags

`isMoment(type)` (exported from `src/adapter/retention.ts`) marks event types
that deserve big presentation: `Born`, `BornOutsideMarriage`, `Stillbirth`,
every `Died*`, `Married`/`Bond`, `Hailstorm`, `LevyCalled`, `Conscripted`,
`ReturnedFromWar`, `Slaughtered`, `EstateShared`, `PublicWorks`.

The flag rides as `moment: true|false` on:

- `/api/observe` → `eventsText[]` and `doneToYou[]`
- `/api/stream` SSE payload → `events[]`
- every `/api/since` item

## i18n

New keys (both `en` and `cs`, added to `src/i18n/index.ts`; no existing key
changed): `since.*`, `bondNews.*`, `arc.*`, `first.*`, `coming.*`, `trade.*`.
`missingKeys()` reports zero gaps in either language.

## Known limits

- The digest's "people you know" section reports **public** events only; a
  local-visibility illness (`TookIll`) in another region will not appear even
  for a close friend — the wall errs closed.
- `perc.againThisWeek` renders ordinal counts as "3th" in English; the key
  predates this work and is left untouched.
- Spouse pregnancy detection covers `spouse`/`betrothed` bonds; a secret
  lover's pregnancy is deliberately absent until it is `known` or showing.
