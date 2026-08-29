# The Noir Author API — the pen, not the hand

*Status: built. `src/adapter/author.ts`, proven by `test/author.test.ts`.*

The owner's question was *"jak moc se Noir může zapojit do vytváření světa?"* The design
answer stands in `docs/content-model-design.md` §7 and `docs/content-canon-0.1.md` §VI;
this document describes the implementation of it.

## The two capabilities, and the line

```
WORLD PARTICIPANT          WORLD AUTHOR
lives in the world         defines what CAN exist
same acts as anybody       world.author.*  →  /api/author/*
same physics               server-side capability by runtime context
cannot mint coin           cannot place instances
```

**CONTENT DEFINITION ≠ WORLD INSTANCE.** Noir may publish `building_type: brewery`; no
brewery appears anywhere. Somebody in the world still has to found it — get the land, pay
for the stone, put in the labour, own the result — out of a real purse, under the same
physics as everybody else. `publishContent` counts `places`, `characters` and `inventory`
before and after every publish and refuses the whole draft if a single instance row
appeared (invariant 9), and the mead test asserts on top of that that **no coin total in
the world moved** across the entire authoring session.

Everything posted here walks past all ten invariants in `src/content/validate.ts` with
**no exemption** — the same door the seed and the administration use. A recipe that
returns more than it takes, an item with no purpose or no source, a price outside the
0.7–2.0× band, an intimate capability not marked adults-only in the definition: refused,
verbatim, with the invariant number attached.

## Authorization — never a secret in a prompt

Every route requires the header `x-author-token` matching `WORLD_AUTHOR_TOKEN` from the
environment (`.env`, loaded by `src/core/env.ts`).

- **Unset → 503 `authoring_not_configured` on every route.** A capability that is off is
  off, not open.
- **Wrong or missing header → 403 `bad_author_token`** (compared constant-time).
- The token lives in `.env` on this side and in Noir's runtime config on hers. It never
  appears in a prompt, a chat, or anything a mind reads as context — authorship is a
  property of the runtime carrying the request, not of anything the mind can say.

How to mint and hand over the token: see the `WORLD_AUTHOR_TOKEN` section of
`.env.example`.

## The routes

All under `/api/author/`, all JSON, provenance **forced** to `added_by: 'noir'` on every
row — an author does not get to sign somebody else's name.

| Route | What it does |
|---|---|
| `POST /api/author/item-type` | one item type, through `publishContent` |
| `POST /api/author/recipe` | one recipe |
| `POST /api/author/building-type` | one building type |
| `POST /api/author/building-level` | one rung of one type's ladder |
| `POST /api/author/capability` | one new verb the world understands |
| `POST /api/author/publish` | a **compound draft** — any mix of the five kinds, atomically |
| `POST /api/author/validate` | the same draft as a **dry run**: every violation reported, nothing kept |
| `POST /api/author/purpose` | a new edge in the purposes graph, through `definePurpose` (which itself refuses output-from-nothing) |
| `POST /api/author/image` | a picture into the visual dataset via `putImage`, **`gate` forced to `'none'`** |
| `GET /api/author/content/:kind` | read back what exists: `capabilities`, `item-types`, `building-types`, `building-levels`, `recipes`, `purposes`, `images`, `counts` |

Bodies mirror the row shapes in `src/content/schema.ts` (camelCase; `item_types`-style
snake_case keys are accepted on drafts). Sensible defaults apply exactly as in
`src/content/store.ts`. Responses: `200 {ok:true, published, events, warnings}` on
success, `422 {ok:false, errors, warnings}` on a validator refusal (each error carries
`invariant`, `code`, `subject`, `message`), `400` for a malformed definition.

**Why `publish` exists alongside the per-kind routes:** an item and the recipe that
produces it can only land together — the item alone has no source (invariant 4), the
recipe alone names an unknown good (invariant 3). One draft, one savepoint, one verdict.
`validate` takes the identical body, so the loop is: validate → read the findings →
adjust → validate → publish.

**Why images force `gate: 'none'`:** the `adult_private` gate is granted by the world's
own event log alone — both people adults, the rung actually reached together. A rule an
external mind can author is a rule an external mind can weaken, so the gate column is
simply not writable through this door (see the two rules at the top of
`src/visual/dataset.ts`). An author may add pictures; she may never mark one reachable
through somebody's private life.

## Content arrives as news

Every successful publish emits one public world event per definition:

```
type: 'ContentAuthored'   visibility: 'public'   salience: 0.6
textKey: 'ev.contentAuthored'
textParams: { name: '<id>', addedBy: 'noir' }
payload:  { kind, id, addedBy: 'noir' }
```

The village mumbling *"they say there is a new thing called mead"* is content arriving
**as** news, and it costs nothing — no instance, no coin, just the record and the talk.

> **Open item for whoever owns `src/i18n/`** (not touched here, out of this change's
> scope): add the dictionary entry so the chronicle renders prose instead of the key —
> `'ev.contentAuthored': 'They say there is a new thing called {name}.'` (en) and
> `'ev.contentAuthored': 'Prý existuje nová věc jménem {name}.'` (cs). Until then the
> event still lands correctly; it just renders as its key.

## The mead walkthrough (what the test proves)

`test/author.test.ts`, the scenario straight from the design doc:

1. `POST /api/author/validate` with `{mead item, recipe honey+water→mead}` →
   `ok:false`, invariant 3, `unknown_item`: *"make_mead names the item "honey", which is
   not defined."* Nothing is kept. A real `publish` of the same draft is 422 and leaves
   nothing behind either.
2. `POST /api/author/item-type` `{id:'honey', capabilities:['recipe_input'],
   referencePrice:1.2, sourcedBy:'market'}` → published: it has a source (the market,
   like iron) and a use (something is made out of it).
3. Re-`validate` the same draft → `ok:true`.
4. `POST /api/author/publish` → mead and `make_mead` land atomically, `added_by:'noir'`
   in the tables, reachable through the `brewing` capability (any brewing house can run
   it; the tavern's own bound recipe still wins first place). Three public
   `ContentAuthored` events exist.
5. **And the world did not move.** Places, characters, inventory rows, inventory units,
   character coin, house coin and treasury are byte-identical to the snapshot taken
   before step 1 — and there is no mead or honey in anybody's hands.

Also proven there: 503 when unconfigured, 403 on a wrong token, `gate:'none'` forced on
an image that asked for `adult_private`, and two conservation violations refused with the
validator's exact words (`from_nothing`, `loop_of_gain`).

## What is deliberately absent

- No route creates a place, a character, or an inventory row. Founding things **from
  inside** the world (canon §VI's other half) is participant work through `/api/act`,
  under travel, coin and labour like everybody else.
- No route touches prices, purses, the treasury, or anybody's state.
- No route deletes. Content is retired/superseded through the store's own functions;
  history stays.
- No exemption from any invariant, and no way to sign a row as anything but `noir`.
