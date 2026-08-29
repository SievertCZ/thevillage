# The Administrator

Three questions, three answers that are now yes:

- **Is the administrator separated from the players?** Yes — a `role` on the account,
  checked on every request, invisible from inside the world.
- **Does the administrator see the whole state of the village?** Yes — `GET /api/admin/state`
  and the dashboard at `/admin.html`, reading world truth on purpose.
- **Does the administrator have a console to create items, objects and so on?** Yes — the
  console tab on `/admin.html`, and every definition it creates goes through the content
  validator with no admin bypass.

Code: `src/adapter/admin.ts` (routes, role, migration), `public/admin.html` (dashboard +
console), gating wired in `src/adapter/server.ts`.

---

## 1. Separation — the role

- Accounts live in `data/accounts.sqlite` (ADR-0009/0014: never world state). The admin
  layer adds one column at startup, on the same CREATE-if-missing pattern as
  `migrateColumns` in `core/db.ts`:

  ```sql
  ALTER TABLE accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'player'
  ```

  `core/db.ts` itself is untouched; the migration lives with the feature
  (`ensureAdminAccounts` in `admin.ts`, called from `startServer`).

- **Seed rule:** the account with email `jan.zitko@sievert-consulting.cz` is promoted to
  `role='admin'` — at startup if present, and lazily on its first admin request if it
  registers while the server is already running. Every other account is `player` until an
  operator changes the row.

- **Gate:** every `/api/admin/*` route requires a session whose *account* holds the admin
  role. No session → `401`. A signed-in player → `403`, on every route, verbs included.
  The role is read from the accounts store per request — never trusted from the client,
  never derived from a character.

- **Fixed leaks:** `GET /api/world` (every purse, every need, everybody's whereabouts) and
  `GET /api/character` (memories, feelings, intents of any inhabitant) were open to any
  signed-in player. Both are now admin-only. Players see zero change in play: `observe`,
  `act`, `map`, `who`, `profile`, `since`, `arc`, `coming` are untouched. `/api/me` now
  also returns `role`, which the admin page uses to decide whether to show itself.

## 2. The overview — `GET /api/admin/state` and the dashboard

`/admin.html` (standalone, same verdigris identity, zero dependencies, auto-refresh 30 s)
renders, from truth tables:

| Section    | What it shows |
|------------|---------------|
| Population | alive / dead / away at war, births, open pregnancies, causes of death, minds (native/human/external) |
| Food       | day-meals in the world by good (inventory + granary), coverage per head, average reserve, hungry / desperate / dying counts, who holds the most |
| Economy    | coin supply (purses + houses + treasury), treasury, declared inflows, top purses, trades and coin traded in the last day |
| Society    | caste census (`casteCensus`), standing bonds by kind, pregnancies, conscripts away |
| Shocks     | sky (brooding / last shock), ailing count, war intensity (peace / distant / near) |
| Content    | published definition counts, places standing |
| Event tail | last 50 events, rendered, with day and actor |

**The belief wall does not apply to the administrator**, and the dashboard says so in a
banner: the wall exists to keep *minds in the world* honest; the operator reads the tables
the world runs on. A leak would be this happening quietly — a banner makes it a stance.

## 3. The console — two kinds of power, labelled

**Definitions** (item types, recipes, building types + levels, capabilities) go only
through `publishContent` in `src/content/validate.ts` — the same ten invariants that bind
the seed and would bind Noir. There is no admin bypass; refusals are shown verbatim in
the console, invariant number and all.

```
GET    /api/admin/content/:kind        list  (item-types, building-types, recipes,
                                              building-levels, capabilities; aliases items/buildings/levels)
POST   /api/admin/content/validate     dry run — identical work, rolled back, every violation returned
POST   /api/admin/content/:kind        publish one definition (item-type | building-type |
                                              recipe | building-level | capability), added_by='admin'
POST   /api/admin/content/draft        publish a whole draft (several kinds in one transaction)
DELETE /api/admin/content/:kind/:id    retire, never delete (levels addressed as type#level)
```

**Instances** are the administrator's prerogative and *skip* the validator, because "a
building stands here" is a fact on the map, not an economic rule — the console labels the
difference:

```
GET  /api/admin/spawn/options   kinds (from building_types), living owners, places, regions
POST /api/admin/spawn/place     name, kind, ownerId?, region, connectTo, phases
```

The kind must be a published (validated) building type; the owner must be living; the road
must lead to a real place. The instance inherits the type's defaults (toll, work slots, a
full standing crop if the type yields), gets both directions of the route, and lands in
the event log as `InstitutionFounded` with `added_by: 'admin'` in the payload.

Proven end-to-end on a scratch world: a money-printer recipe is refused with the
invariant-2 message verbatim; the brewery from `test/content.test.ts` publishes through
the HTTP pipe (type + recipe + five levels, no instance created); a brewery instance is
then spawned, connected to the square, and appears in the event tail.

## Notes and limits

- Retiring a definition does not re-validate the remaining set (same as `retire` in the
  store has always behaved). Retire a good's only source and the world will hold rows the
  validator would now complain about — run the console's dry-run with an empty draft to
  audit the published set at any time.
- `profession`, `visual-asset`, `visual-trigger` and `reference-price` from the design
  doc's §6 route list are not wired: the underlying tables/subsystems do not exist yet.
- The role model is two-valued (`player` / `admin`). No moderator tier.
- The nameKey of a published definition falls back to the key itself in the UI until a
  translation is added to `src/i18n` — publishing content does not edit i18n.
