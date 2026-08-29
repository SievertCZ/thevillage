# Visual: what the image dataset needs wired elsewhere

**Owner of this document:** the visual worker.

Sections marked **REQUESTED** or **RECOMMENDED** have **not** been applied: every
one of them is in a file another worker owns (`src/adapter/server.ts`,
`src/core/db.ts`), so the change is written out exactly rather than edited in.
Sections marked **DONE** or **FYI** are statements of fact about work that has
already happened inside `src/visual/` and `scripts/`, which this worker owns.

The visual layer itself is finished and self-contained: `src/visual/dataset.ts`
creates its own table on first use, `src/visual/context.ts` reads the world
without writing to it, `src/visual/identity-record.ts` pins each face and
anchors it, and `scripts/generate-images.ts` produces the set. None of that
needs anybody's permission to run. What follows is only what is needed to get
the pictures onto a page.

---

## 0. FYI — a person now looks like one person

Jan's report was that an inhabitant looks slightly different in each of their
pictures. The cause was not the prompts. fal.ai's `flux/schnell` has **no
reference conditioning**, so each of a person's four slots was painted from the
DESCRIPTION alone — four paintings of the same described woman rather than four
views of one face.

The fix is an anchor. For each person:

1. `ensureAnchor()` renders ONE picture first — front on, plain ground, the face
   filling the frame — and records it in `visual_identities.anchor_images`.
2. Every later slot is rendered with `identity: { anchor }`, and the renderer
   conditions on that face rather than on the sentence.

This needs a renderer that can condition on a reference. fal cannot; the atelier
can. `scripts/atelier-local.ts` is a `noir.render/1` server that provides it —
see `.env.example` for the two values, which had never been set anywhere and had
to be minted.

**Nothing in this changes any interface below.** `resolveImage` returns the same
shape it always did; the pictures behind the urls are simply of the right person
now. Measured 2026-08-28 on an RTX 5090: 12–18 s per picture, $0.00.

---

## 1. DONE — `/art/` serves one directory

Previously this section asked for `public/art/` to be served alongside
`data/art/`. **That request is withdrawn and must not be reinstated.**

There is ONE art directory, `data/art/`, and `src/adapter/server.ts:146` already
serves exactly it. `public/art/` does not exist. The split was live only briefly
and caused precisely the bug it looks like it would: a url named a file the
`/art/` branch never looked in, so the picture existed on disk, the dataset row
existed, and the page 404ed.

Two small tidies left over from the split. The comment at
`src/adapter/server.ts:142` still describes two directories ("`public/art` from
the dataset itself") and now describes something that does not exist. And at
`src/adapter/server.ts:146`:

```ts
const file = [join(ART_DIR, name)].find((f) => existsSync(f));
```

A one-element array searched with `.find` is the shape of the two-directory
version. It is correct as it stands, so this is cosmetic:

```ts
const file = join(ART_DIR, name);
if (!existsSync(file)) { res.writeHead(404).end('not found'); return; }
```

### 1a. BUG — one url is built with the wrong extension

`src/adapter/server.ts:605`:

```ts
portrait: t.byId ? `/art/${t.byId}.png` : null,
```

Every picture in `data/art/` is `.jpg`. This url can never resolve and always
falls through to a 404. Every other call site in that file already uses `.jpg`.

---

## 2. RECOMMENDED — resolve pictures through the dataset

**Why:** the server currently answers with `artUrl(id) ?? proceduralSvg`, which
is "the one picture of this thing". The dataset answers "the right picture of
this thing, in this situation" — which is the whole of canon §IV. Until this is
wired, the interiors, the improved exteriors, the full-lengths and the risen
portraits exist on disk and in the table but never reach a page.

**Import:**

```ts
import { resolveImage } from '../visual/dataset.ts';
import { buildContext } from '../visual/context.ts';
```

**The place header / arrival**, where `placeArt` is built (~line 593):

```ts
placeArt: resolveImage(
  world.db, 'place', obs.place.id,
  buildContext(world.db, { subject: { kind: 'place', place: placeRow }, viewer: me, inside: true, tick: world.tick }),
  'interior',
).url,
```

`inside: true` because the observer is standing in it. The map and the exits
list want the same call with `inside: false` and slot `'exterior'` — which
returns the `improved` picture on its own once the place has risen a level,
because that predicate is already stored against the level it was painted at.

**A person in a list or a scene** (~lines 596, 824, 930, 1112):

```ts
portrait: resolveImage(
  world.db, 'character', c.id,
  buildContext(world.db, { subject: { kind: 'character', character: c }, viewer: me, tick: world.tick }),
).url,
```

With no slot argument this returns the best eligible picture, which is the
`portrait` normally and the `risen` one once they have climbed a band. It never
returns the `undress` image (priority −1, and gated), so it is safe on a list.

**A character sheet** wants `'full'`, which falls back to `portrait` for anyone
whose full-length has not been made.

`resolveImage` never returns nothing: with no dataset row it falls back to
`/api/portrait/<id>.svg` and `/api/place/<id>.svg`, the routes that already
exist. Wiring it can therefore not make a page worse.

**Until this is wired there is a bridge, and it should be removed with it.**
Every page currently asks `artUrl(id)` — `/art/<id>.jpg`, the bare name, not the
slot name. So when the runner renders a character's `portrait` (or a place's
`exterior`) it also copies those bytes over `<id>.jpg`. Without that copy the
whole identity-conditioned regeneration would be invisible in the actual game:
the files would be right, the dataset would be right, and every portrait on
screen would still be the old drifting one. It is a copy, never a second render.
Delete it when the calls above replace `artUrl`.

**Anchors are not slots and must never be displayed.** They are filed as
`<characterId>__anchor.jpg` and are deliberately absent from the `images` table,
so nothing above can return one. If you ever add them, they will start winning
portrait lookups.

---

## 3. RECOMMENDED — the private slot, when a scene has actually got there

**Why:** the `undress` images exist and are correctly unreachable. They should
stay unreachable everywhere except one place: a private two-person scene between
people who have reached that rung in the world.

```ts
// Only in the private scene view, never in a list, never in a place view.
const ctx = buildContext(world.db, { subject: { kind: 'character', character: them }, viewer: me, tick: world.tick });
const priv = resolveImage(world.db, 'character', them.id, ctx, 'undress');
// priv.url === '' means "there is no such picture for you". Show nothing.
```

`buildContext` fills `rung` from `rungState()` — the event log, not a flag — so
this cannot be spoofed from the client, and the gate in `dataset.ts` refuses it
regardless of what any `showWhen` says. **Do not add a fallback here.** An empty
url is the correct answer and must render as no image.

The slot depicts a state of dress and never an act: a person alone, covered, in
a linen shift with a blanket, seated by a candle, hands in their lap. That is
what the prompt says and what the renderer returns; it was checked, not assumed.

---

## 4. REQUESTED — the content API route from canon §VI

Canon §VI names `POST /api/content/image`. The handler is three lines because
all the validation is in `putImage`, which rejects a bad `showWhen`, a bad slot
name, an unknown `subjectKind` and an unknown `addedBy` before anything is
written.

**Route:** `POST /api/content/image`

```ts
// body: { subjectKind, subjectId, slot, url, showWhen?, addedBy?, priority?, caption? }
if (path === '/api/content/image' && req.method === 'POST') {
  const b = await readJson(req) as PutImage;
  // The gate is NOT settable from outside. An external mind may add pictures;
  // it may not mark one reachable through somebody's private life.
  const row = putImage(world.db, { ...b, gate: 'none', createdTick: world.tick });
  return json(res, 200, { image: row });
}
```

Response: the stored row, `showWhen` already parsed.

Errors: `putImage` throws with a readable message (`showWhen: op must be one of
eq, ne, ...`). 400 with `{ error: String(err) }` is the right shape.

**Two things this route must keep:**

- `gate: 'none'`, forced. Everything else in the body is the caller's business.
- `addedBy` from the authenticated identity, not from the body, once there is
  an authenticated identity to take it from.

**Read side, for the administration:**

```
GET /api/content/images/:subjectKind/:subjectId   ->  listImages(db, kind, id)
```

---

## 5. FYI — the tables

`images` is created by `ensureImageSchema()` inside `src/visual/dataset.ts` on
first use, so it needs nothing in `db.ts`. Written here only so the schema is on
the record in one place:

```sql
CREATE TABLE IF NOT EXISTS images (
  id               TEXT PRIMARY KEY,
  subject_kind     TEXT NOT NULL,              -- place | character | item
  subject_id       TEXT NOT NULL,
  slot             TEXT NOT NULL,              -- free-form: exterior, undress, winter, after_the_fire
  url              TEXT NOT NULL,
  show_when        TEXT NOT NULL DEFAULT '{"always":true}',   -- JSON predicate
  added_by         TEXT NOT NULL DEFAULT 'seed',              -- seed | admin | noir | claude
  gate             TEXT NOT NULL DEFAULT 'none',              -- none | adult_private
  priority         INTEGER NOT NULL DEFAULT 0,
  caption          TEXT,
  prompt           TEXT,
  seed             INTEGER,
  created_tick     INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL DEFAULT '',
  superseded_by    TEXT,
  supersede_reason TEXT
);
CREATE INDEX IF NOT EXISTS images_subject ON images (subject_kind, subject_id, superseded_by);
CREATE UNIQUE INDEX IF NOT EXISTS images_slot_url ON images (subject_kind, subject_id, slot, url);
```

**Rows are never deleted.** `supersedeImage(db, id, replacementId, reason)`
marks one retired and leaves it in place.

`visual_identities` was already in the schema. The audit found why it never
worked: there was exactly one `UPDATE` against it in the whole codebase and no
`INSERT` anywhere, so the update matched zero rows every time,
`characters.visual_identity_id` was always null, and identity conditioning had
nothing to condition on. `src/visual/identity-record.ts` is the missing half and
writes it now. Nothing is needed from `db.ts`.

---

## 6. FYI — where the pictures are, what they cost, and how to remake them

| | |
|---|---|
| `data/art/` | **the** art directory. One flat directory, one name per picture: `<subjectId>__<slot>.jpg`, plus `<characterId>__anchor.jpg` for the references. There is no second directory and there must not be one. |
| `data/art-backup-2026-08-28/` | the 181 pictures as they were before the first identity-conditioned regeneration. Delete once the new set is accepted. |
| `data/atelier-cache/` | the local atelier's own copies. Disposable. |

```
node --no-warnings scripts/generate-images.ts --plan          # the bill, unspent
node --no-warnings scripts/generate-images.ts                 # make what is missing
node --no-warnings scripts/generate-images.ts --anchors-only  # just pin the faces
node --no-warnings scripts/generate-images.ts --force --slots portrait,full,risen,undress
node --no-warnings scripts/generate-images.ts --tidy          # retire what was replaced
node --no-warnings scripts/generate-images.ts --selftest      # resolution and the gate
```

**Do a full regeneration in two passes, anchors first.** It is markedly faster:

```
node --no-warnings scripts/generate-images.ts --anchors-only
node --no-warnings scripts/generate-images.ts --force --slots portrait,full,risen,undress
node --no-warnings scripts/generate-images.ts --tidy
```

An anchor is rendered without conditioning and a slot is rendered with it, which
are two different model graphs. Interleaving them — one anchor, four slots, next
anchor — makes the GPU swap models 32 times, and the swap costs more than the
render: measured 2026-08-28, about 80 s per picture interleaved against 12–18 s
when the graph stays put. Two passes means one swap.

`--tidy` matters after a regeneration. A picture adopted from before the dataset
existed (`ch_mara.jpg`) sits in slot `portrait` beside the new anchored one
(`ch_mara__portrait.jpg`) at the same priority, and which one wins comes down to
whose timestamp is later. `--tidy` marks the older one superseded so it cannot
win at all. It changes nothing that is displayed today; it removes a way for
that to change by accident tomorrow. Idempotent, and safe to run at any time.

It retires a bare-name picture **only** when the slot-named render is actually
there to take over — `/art/<id>__<slot>.jpg` specifically, never just "some
other picture in the slot". That distinction is load-bearing. A slot may hold a
picture that is only sometimes true (a winter exterior, the mill after the
fire), carrying a `showWhen` that is false most of the time; accepting one of
those as the replacement would retire the only unconditional picture of the
place and drop it to the procedural mark on every ordinary day. An earlier
version of `--tidy` did exactly that to the mill, which is how this is known.

It skips anything already on disk unless `--force`. `--no-identity` renders
deliberately unconditioned, which is worth exactly one thing: rendering the same
slot with and without the anchor to see whether conditioning did anything.

**`--force` does not re-anchor, and must not.** It means "paint these slots
again", never "and pick a new face for everybody first". A face is decided once
and referred back to — that is the entire mechanism — so a person who is
re-rendered has to come back as the same person. Re-anchoring on every forced
run would also put an unconditioned render between every conditioned one and
make the GPU swap models all over again. `--force-anchors` is the separate,
explicit way to give the village new faces.

**Cost.** Through the atelier a render is $0.00 and 12–18 s of your own GPU.
Through fal it is about $0.003/megapixel and the faces drift. The `--plan`
estimate assumes fal, so it reads high for an atelier run.

**One extra render per person, once, ever** — the anchor. It is not a slot and
nothing displays it.

---

## 7. FYI — three things learned about this renderer

Written down because they are not obvious and both cost a render to discover.

**flux-dev ignores the negative prompt.** It is a distilled model running at
cfg 1.0, where classifier-free guidance is not applied. An anchor rendered with
`hat, hood` in the negative came back wearing a headscarf. The `NEG_PERSON` and
`NEG_PLACE` strings in `slots.ts` are therefore very nearly decorative on this
provider — correct to keep for fal and for any future SDXL workflow, but
anything that must actually happen has to be said in the POSITIVE prompt.

**Age has to be physical, and it has to come first.** `a woman in their forties`
returned somebody of about twenty-two for a character the database says is 54.
`a 54 year old woman, middle-aged, weathered lined face, crows feet, ...` at the
front of the prompt returns a 54-year-old. See `ageLook()` in
`identity-record.ts`.

**The GPU is shared with the local LLM, and that is what makes timings jump.**
LM Studio holds `qwen/qwen3.6-35b-a3b` and an embedding model resident on the
same RTX 5090, leaving ComfyUI about 19 GB of 34 GB. That is not enough to keep
flux1-dev-fp8 + t5xxl + PuLID + EVA-CLIP resident between renders, so it reloads
them, and a picture that takes 12 s with the models warm takes minutes when they
have been evicted. Nothing is wrong when that happens and nothing here can fix
it — it is one card doing two jobs, which is exactly the consequence ADR-052
listed under "GPU je sdílený, nedělitelný zdroj". Unloading the LLM before a
large batch is Jan's call, not this runner's; the two-pass order above is what
can be done without touching it.

These compound: because every slot now conditions on the anchor, an anchor that
comes back twenty years too young locks that mistake into all four of a person's
pictures — and equally, fixing the anchor fixes all four at once. That is the
practical argument for anchoring, over and above the likeness.
