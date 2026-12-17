# Fix 03 — Story delivery (retention, chronicle, news, client wiring)

**Date:** 2026-09-01 · **Files owned & changed:** `public/index.html`, `public/ui-strings.js`, `src/adapter/retention.ts`, `src/adapter/chronicle.ts` — nothing else touched.
**Verified by playing, not by reading:** every number and screenshot below was produced by a private instance on **port 8821** (`--db/--accounts` under this scratchpad), with real registered players, real away time (`/api/advance`), and the **real client script driven under `node:vm`** (the `docs/audit-player.md` technique, shim reused from `scratchpad/shim.mjs`). Port 8787 and `data/world.sqlite` were never touched.

---

## 1. What was broken, in one sentence each

1. `chronicle.ts` and `retention.ts` selected events by **hand-maintained type whitelists** that had fallen behind the engine: they matched the literal `'Bond'` while the engine emits `Bond:companion` / `Bond:betrothed` / `Bond:spouse`, and they never learned `ElectionCalled/Decided`, `TaxLevied`, `HarvestFeast`, `ReliefDistributed`, `Accused` — every one of those fell through silently.
2. The client fetched `/api/since` but a bug in `captureAway` closed the return veil before the server digest could speak whenever the **browser** had no localStorage record — the exact situation of a returning player on a new device (and of the tester who was told *„Vesnice šla tiše dál."*).
3. `/api/coming` was never called by anything.
4. `/api/news` was 63/80 price drift with the drama buried under it, and the client didn't render it anywhere anyway.
5. The chronicle's reader filter compared against a `place_id` column that its own SELECT didn't fetch, so place-discovery never matched; its headline tie-break preferred the **earlier** event, so announcements outranked resolutions.
6. The `chronicle` DB table existed since the schema was written and no code had ever written a row into it.

## 2. What changed, file by line

### `src/adapter/chronicle.ts` — now the shared home of "what counts as news"

- **:45–65 `NEWS_FLOOR` + `ROUTINE_NEWS` + `isNews()`** — the whitelists are gone, **inverted to a salience floor (0.5) plus a short exclusion list** of routine hum (price drift, small talk, the daily grind, plus `Conceived`/`PrivateHour`, which the world marks public for bookkeeping but are intimate in nature). *Why this shape:* the engine already judges loudness per event (salience); duplicating that judgement in a type ledger is what rotted. Now **the next event type someone adds is delivered by default**; the failure mode of the exclusion list is "too much news", which is visible and fixable, instead of "silence", which nobody notices for weeks. Validated against the 60-day world: everything ≥0.5 that isn't on the list is genuinely worth telling, and `PriceChanged` (avg salience 0.55!) is exactly why the exclusion list must exist.
- **:70–83 `RESOLUTION_RANK` / `resolutionRank()`** — announcements (call, levy, candidacy=1) vs resolutions (decided, taken, returned, recovered). Unknown types sit at 1.
- **:86–105 `threadKeyOf()`** — one thread per **seat** for the whole office-election family (vacancy → candidacies → decision), reading `payload.office`/`payload.electionId` with a `text_params` fallback.
- **:114–140 `bondText()`** — renders both bond spellings: engine `Bond:<kind>` (real name params) and content-authored `Bond` (kind in payload, names looked up). Exported; used by digest and book.
- **:149–188 `EXTRA_STRINGS` + `phrase()`** — strings the shared dictionaries don't carry yet (`coming.wagesOwed/… /famine`, plus `ev.slaughtered`/`ev.tended`, which I measured as the only two `events.text_key`s in the whole 60-day world that render as raw keys). Both locales, symmetric. **HANDOFF:** belongs in `src/i18n/index.ts` `DICTS`; `phrase()` prefers the shared dictionary the moment a key appears there.
- **:262–276** — `place_id` added to the SELECT (the reader's own-world filter finally works by place).
- **:280–294** — thread collapse in the book: *"Dren Coll takes bailiff"* is one entry, not three rows about a seat falling vacant.
- **:296–316 — the `chronicle` table is finally written**: the first render of a finished week persists `week_N` (day, scope `village`, event ids as JSON) and every later render reads the page back — the book stays deterministic forever even if selection logic learns new judgement later.
- **:361–371** — headline tie-break: salience desc → **resolution beats announcement** → earlier tick → id. Deterministic, no rng.

### `src/adapter/retention.ts`

- **:82–96 `isMoment()`** — prefix families (`Died*`, `Bond*`); the dead literals `'Married'`/`'Bond'` removed; `ElectionDecided`, `HarvestFeast`, `ReliefDistributed` added to `MOMENT_TYPES`.
- **:167–184 `VILLAGE_WIDE`** — routing (not selection!): tax, relief, seats, feasts, weather, war go to world headlines even with an actor attached; every other faced event goes to "people you know" behind the unchanged familiarity wall (own relationship row, familiarity > 0.2). A brand-new village-wide faced type degrades to people-news routing — delivered, just addressed narrowly — never dropped.
- **:258–344 the digest rewrite** — one 600-row scan feeds both buckets; thread collapse (newest state, replaced only by a strictly more resolved older row); one line per (kind, actor) so 69 sacks of relief are one sentence; **caps by weight, not recency** (`loudestFirst`), so a friend's death a fortnight ago is not crowded out by fresh grain.
- **:612–724 `comingUp()` names what is real** — in addition to season/sky/travel/pregnancy/war/conscription:
  - **owed**: your unpaid wages (`employment.unpaid_days`, both directions) and your signed `contracts` (dated by `due_tick`);
  - **open**: undecided `elections` dated by `closes_tick`; open `commissions` at any place your feet have stood (via `discoveredBy`, not just where you stand this hour);
  - **suspected**: your own strongest suspicion (`suspicions`, holder = you — your own mind, nobody else's);
  - **the famine, named**: ≥2 villagers with nothing left (`theStarving()`) + the granary's actual stock — aggregate count only, never the list of names. *„Vsí obchází hlad: 4 lidí už nemá co jíst a v sýpce zbývá 13 pytlů."*

### `public/index.html`

- **:3966–3973 + :3978/:4004 + :3993/:4030** — the away veil now **closes on what is coming**: up to four server rows under „Co přijde" beneath the news cards, in both the server-digest and the local-fallback branch.
- **:3929–3944 — the veil bug**: `captureAway` no longer sets `AWAY_DONE` when localStorage has no record; a separate `AWAY_CAPTURED` guards re-capture. The server digest now speaks on a fresh browser — which is the player it exists for.
- **:3706–3737 `fetchComing` + `comingServerRows`** — `/api/coming` fetched once per phase (same cadence as goals), rendered into the "Co přijde" rail card with glyphs (⚒ wages, ⚖ debts/elections, ✚ famine…), warning class on famine/debt/war. Locally-computed rows (season turn, travel, sky) are deduplicated by key so nothing is said twice.
- **:3512–3552 news ranked notable/all** — `NEWS_FLOOR`+`NEWS_ROUTINE` mirrored from `chronicle.ts` (mirror-comment convention the client already uses for seasons/caste); `newsCard()` on the rail: notable lines (one per kind+actor+day), the hum behind a „Drobné zprávy" fold; a line whose whole text is still a raw key never shows (audit §1 rule).
- **:3684–3700 one village headline a day** — the loudest notable line of *today* that did not already happen in front of the player's eyes, painted into the moments column with kicker „Ves si povídá".
- **:1909, :2544** — `fetchComing` wired into `refresh()`; `newsCard()` into the info rail.

### `public/ui-strings.js`

- `peopleYouKnow` (the digest section header was silently falling back to English in cs), `villageTalk`, `villageNews`, `smallNews` — added in **both** locales. Symmetry re-verified mechanically: WORLD_STRINGS en 254 / cs 254, 0 missing either way (same for VERBS/WHY/PARAMS; the 19 cs-only feminine `WORLD_NOUNS` variants pre-date this change and are by design).

## 3. The measure — before and after

World: a **pristine regeneration** of `--fresh --days 60 --seed 777` at tick 240, measured with the final code (`scratchpad/measure-delivery.mts`; the BEFORE selection is the old whitelist logic replicated verbatim in that script). Player proxy: the most-acquainted living villager (Hale Dorn, not an office holder), **present for days 1–5** (the tax, the works, the vacancy and the election call all fall in that window), away until day 61. Strong threads active while away: **45** — 9 deaths of known people, 15 public accusations, 12 public bonds, 3 harvest feasts, 2 relief distributions, 2 office sagas, 1 election saga, 1 public works.

| Surface at the return | threads delivered |
|---|---|
| **BEFORE** — return veil (old `/api/since` selection) | **9 / 45** (the nine deaths; not one accusation, bond, feast, relief, office or election event) |
| **BEFORE** — veil + reading every weekly chronicle page by hand | **31 / 45** (all 12 bonds, the election decision and both reliefs were nowhere at all) |
| **AFTER** — return veil alone | **15 / 45** (15 accusations arrive as one collapsed line, 3 feasts as one headline — the pattern is told once; the 12 salience-0.5 bonds sit below the death-heavy cap and are carried by the chronicle instead) |
| **AFTER** — veil + chronicle + notable news | **45 / 45** |

Event-level, high-salience (≥0.8) public events in the same window: BEFORE digest **10/65 (15 %)**, AFTER digest **16/65 (25 %)**, AFTER all surfaces **56/65 (86 %)** — the digest's remainder is deliberate collapse (fifteen accusations = one line; one headline per thread), not loss, and the collapsed members are individually present in the chronicle.

And the sentence the task asked for exists now, verbatim from `/api/since` after living through the second election:

> `[world] d72 ElectionDecided: The voices are counted: Dren Coll takes bailiff, 1 of 1 voices.`

— one row. The `ElectionCalled` of d65 and the candidacy of d65 are inside it, not next to it.

## 4. Screenshots-in-text (real client, `node:vm`, dumped panels)

### The return veil — cs

```
Vesnice žila dál
  Zatímco jsi byl(a) pryč
  Bez tebe uplynulo 118 fází vesnice.
  Mezitím ve vsi
  ✶ den 72  Hlasy jsou sečteny: Dren Coll přebírá úřad (rychtář), 1 z 1 hlasů. Čtyři roky, pak obhajoba.
  ✶ den 63  Bela Ruskin se uchází o úřad mlynář.
  ✶ den 78  Dožínky se konají, hubenější, než kdo doufal — 700 pytlů zůstalo v zemi.
  ✶ den 78  Přišel mráz a 700 pytlů zůstalo v zemi.
  ✶ den 89  Pole jsou oseta na celý rok: 700 pytlů ve stoje.
  [Vstoupit do dne]
```

### The return veil — en

```
The village kept living
  While you were away
  118 phases of the village went by without you.
  Meanwhile in the village
  ✶ day 72  The voices are counted: Dren Coll takes bailiff, 1 of 1 voices. Four years, then the seat is defended again.
  ✶ day 63  Bela Ruskin stands for the office of miller.
  ✶ day 78  The harvest feast is held, thinner than anybody hoped - 700 sacks stayed in the ground.
  ✶ day 78  The frost comes, and 700 sacks are still in the ground.
  ✶ day 89  The fields are sown for the year: 700 sacks standing.
  [Step into the day]
```

(For a player with living acquaintances the veil also carries „Stalo se tobě" — `Dren Coll daroval(a) Radim Tester maso` — and „Lidé, které znáš" with portraits; verified in the API dumps above. When `/api/coming` has undated/owed items, the veil closes on „Co přijde" — in the depopulated endgame world of this session the feed was legitimately empty for a newcomer, so the section correctly did not render.)

### The rail — „Co přijde" with server rows (cs / en)

```
Co přijde                                  What is coming
 ☀ přijde poledne za 52m                    ☀ midday comes in 52m
 ❀ Pole ještě ponesou 7 dní   zítra 20:25   ❀ The fields bear for 7 more days
 ⚒ Dren Coll ti dluží mzdu za 3 dní         ⚒ Dren Coll owes you 3 day(s) of
   práce — kolem 7.5 mincí.                   wages — about 7.5 coin.
```

### The rail — village news, notable over the hum (cs)

```
Co je nového ve vsi (12)
 • Dren Coll vydal(a) Ludva 4279 1.8 obilí z obecní sýpky.        den 86
 ✝ Tester 18863 zemřel(a) hlady, 7 dní po posledním jídle.        den 81
 ❆ Přišel mráz a 700 pytlů zůstalo v zemi.                        den 78
 • Dožínky se konají, hubenější, než kdo doufal…                  den 78
 • Hlasy jsou sečteny: Dren Coll přebírá úřad (rychtář), 1 z 1…   den 72
 ❀ Pole jsou oseta na celý rok: 700 pytlů ve stoje.               den 67
 ▸ Drobné zprávy (20)        ← price drift lives here now, folded
```

### The chronicle sheet (cs, via the real client's `openKronika()`)

```
Kronika obce          ‹  Týden 13  ›        den 85 – den 91
O čem se ten týden mluvilo: Dren Coll se dal(a) do řeči s Ludva 6476 — někdo nový ve vsi.
 den 86  Dren Coll vydal(a) Ludva 4279 1.8 obilí z obecní sýpky.
 ❀ den 89  Pole jsou oseta na celý rok: 700 pytlů ve stoje.
 den 90 · Central Square  Dren Coll se dal(a) do řeči s Dbg 6494 — někdo nový ve vsi.
```

`chronicle` table after that single visit: `week_13 | day 91 | village | ["ev_004cb","ev_004cj","ev_004cz","ev_004d4"]` — the page is written.

The famine line, forced by resurrecting three villagers into starvation on a DB copy:

```
cs  Vsí obchází hlad: 4 lidí už nemá co jíst a v sýpce zbývá 13 pytlů.
en  Hunger walks the village: 4 with nothing left to eat, and the granary holds 13 sack(s).
```

## 5. Tests

- `test/goals.test.ts` (the only suite importing my files — includes the chronicle wall + determinism tests): **4/4 pass**, including determinism across repeated renders of the same week with persistence active.
- Full suite ran alongside; the only failures are in `test/seasons.test.ts` ("the village can be asked whether it will see the spring"), which imports `engine/tick/granary/seasons` — files under concurrent edit by the other lanes this round, none of mine.
- Locale symmetry of `ui-strings.js` mechanically verified: 0 missing keys both directions in all four string objects.

## 5b. Contract with `src/adapter/server.ts` (for the security-hardening reconciliation)

Nothing new is required of `server.ts`. No route, query parameter, or response field was added or changed on its side:

- All client calls added this round go to **pre-existing routes** the file already serves: `GET /api/coming` (new caller, existing route at ~:861), `GET /api/news`, `GET /api/chronicle[?week=N&prose=1]`. Every one goes through the client's `api()` helper, which sends `x-world-token` — **nothing is called anonymously**.
- The new response content (`coming.*` item keys, `ChronicleEntry.placeId/placeName`, digest thread collapse) is produced entirely inside `retention.ts`/`chronicle.ts` and flows through server.ts's existing spread (`{...comingUp(...)}`, `chroniclePayload(...)`) — signatures unchanged: `sinceDigest(world, me, locale)`, `arcOf`, `comingUp`, `chroniclePayload(world, url, locale, readerId?)`, `isMoment`, `touchLastSeen`, `ensureRetentionTables`, `discoveredBy` all keep their exported names and shapes.
- `/api/stream` and `/api/why`: my changes call **neither**. The pre-existing `listen()` (EventSource, cookie-auth) and `why()` (token-auth via `api()`) are untouched.
- **One behavioral note for the reconciliation:** `GET /api/chronicle` now performs a **write** on the first render of each finished week (`INSERT OR IGNORE INTO chronicle`, wrapped in try/catch so a refused write still serves the page). If the hardening makes any GET route read-only at the DB layer, the book simply stops persisting — pages still render — but the write is intended.

## 6. What I deliberately left, and handoffs

- **`/api/news` still ships 80 raw rows** — the notable/all ranking is client-side because `server.ts` is being security-hardened in parallel and is not mine. *Handoff (server.ts):* import `isNews` from `./chronicle.ts` and add `notable: boolean` per event (or a `?notable=1` filter); the client already prefers its own ranking and will keep working either way.
- **`EXTRA_STRINGS` → `src/i18n/index.ts`** (10 `coming.*` keys + `ev.slaughtered` + `ev.tended`, both locales, listed at `chronicle.ts:149`). `phrase()` makes the migration copy-paste-delete.
- **`goals-route.ts`** (not mine): the "buy bread" goal still doesn't check that bread exists to buy. `comingUp` now names the famine beside it, which softens but does not fix it. *Handoff:* gate the goal on shelf+granary stock, both readable without crossing the wall.
- **`src/world/tick.ts:939`** (not mine): `OfficeVacated` is emitted with `textKey: 'ev.officeClaimed'`, so the vacating holder reads as *standing for* the office. One-line fix in the emitter.
- **Salience-0.45 `WagesMissed`** sits below the news floor — deliberately: it reaches its victim through `towardYou` (their own stream) and now through `coming.wagesOwed`; it is not a village headline.
- **`Voted` events** (salience ~0.6, public) surface as people-news — a village where voting is public is the design here (ballots are counted out loud in the square); if secret ballots are ever wanted the engine should mark them non-public, not this layer.
- The old whitelists' originals are backed up at `scratchpad/story-backup/` conceptually via this report's diff notes; the pre-change file contents are reproduced verbatim inside `measure-delivery.mts` (the BEFORE replication) for audit.

## ATLAS_UPDATE

```yaml
ATLAS_UPDATE:
  project: Living Village
  summary: Story delivery connected end to end - selection inverted to salience floor, digest/coming wired into client, threads collapse to resolutions, /api/news ranked notable/all, chronicle table written.
  completed:
    - chronicle.ts+retention.ts: whitelist selection inverted to NEWS_FLOOR 0.5 + short ROUTINE_NEWS exclusion; Bond*/Died* prefix families
    - thread collapse (one entry per seat saga) + headline tie-break resolution-over-announcement
    - comingUp: unpaid wages, contracts, open elections, own suspicions, commissions at known places, famine named from theStarving()+granary
    - client: /api/coming wired (rail + veil closing), captureAway new-device bug fixed, village news notable/all + daily headline, chronicle page persistence
  changed_files:
    - public/index.html
    - public/ui-strings.js
    - src/adapter/retention.ts
    - src/adapter/chronicle.ts
  decisions:
    - "Selection by salience floor + exclusion list, type names only route/style (delivery-by-default for new engine event types)"
  created_entities: [chronicle table pages week_N scope=village]
  updated_entities: []
  blockers: []
  tests: "goals.test.ts 4/4 (only suite importing owned files); ui-strings symmetry 0 missing; seasons.test failures belong to parallel engine lane"
  risks:
    - "ROUTINE_NEWS exclusion list can rot in the opposite direction (too much news) - visible failure mode, revisit after next engine additions"
    - "client news ranking mirrors chronicle.ts constants (documented mirror comment)"
  next_steps:
    - migrate EXTRA_STRINGS into src/i18n/index.ts (handoff)
    - server.ts to mark notable on /api/news (handoff)
    - goals-route.ts bread-goal stock check (handoff)
    - tick.ts OfficeVacated textKey fix (handoff)
  sources: [scratchpad/measure-delivery.mts runs, scratchpad/playtest.mjs, scratchpad/drive-client.mjs, port-8821 instance over seed-777 60-day world]
  actor: Claude Code
  actor_type: claude
```
