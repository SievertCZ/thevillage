# Visual polish: what was done in `public/`, and what the server could add

**Owner of this document:** the art-direction worker (scope: `public/**` only).

Everything under **DONE** lives entirely in `public/index.html` and
`public/ui-strings.js` and is already working — verified live on 2026-08-29
against `node src/serve.ts --port 8796` with a scratch db: a fresh account was
registered through the new entry screen end-to-end in Czech, and the logged-out
and logged-in states were screenshotted in both locales. Everything under
**REQUESTED** is in files other workers own and is written out here instead of
edited in.

---

## DONE — the landing

The logged-out view of `index.html` **is** the landing page now. No new route
was needed: the client already showed an `entry` view without a token, so that
view was rebuilt in place and the register/login/join flow underneath it is
untouched (same element ids, same `/api/register`, `/api/login`, `/api/join`
calls, same `MODE`/`NATURE` state machine).

What it looks like:

- **Full-bleed art from the world itself.** A fixed sky layer behind the page
  crossfades between `pl_lantern.jpg`, `pl_square.jpg` and `pl_farm_n.jpg`
  with a slow Ken Burns pan (54s cycle), under a dark verdigris gradient and
  the page-wide grain/vignette. The images load lazily — only when the entry
  view is actually shown — and `prefers-reduced-motion` collapses the whole
  thing to a static frame of the lantern door.
- **The line.** Kicker `WORLD · ŽIVÁ VESNICE`, then the tagline as the largest
  thing on the page, Spectral Light:
  - CS: **„Svět, který se nezastaví, když odejdeš.“**
  - EN: “A world that does not stop when you leave.”
  with a one-sentence concrete promise under it (hunger, memory, courtship,
  burial — while you are away).
- **Three true moments**, each a glass card with real art: Běla's portrait
  ("Pamatují si tě" + the six-bunches-of-flowers courtship line), the north
  farm ("Vládnou roční doby" + the brooding-sky line), Dren's portrait
  ("Jede to dál i bez tebe" + the miller-raised-prices / levy line).
- **The same working forms**, restyled as frosted-glass cards. Every static
  string on the door — labels, placeholders, select options, hints, both cards
  — now goes through `U()` with new `WORLD_STRINGS` keys in both locales, so
  the door is Czech in Czech before anybody has a token (it used to be
  English-only markup). Locale pills (ČESKY / ENGLISH) sit top-right and drive
  the same `#locale` select the header uses.

## DONE — in-game polish pass

- **Texture:** page-wide paper grain (inline SVG `feTurbulence`, no asset) and
  an edge vignette, both fixed overlays. The interface reads as one sheet.
- **Faces:** every portrait (folk grid, known-people cards, chips, stream
  hits, moments, the who-sheet) gets `object-fit:cover`, an inner shadow, and
  a quiet ring coloured by kind of mind — brass for human, verdigris for
  native, ember for external. The who-sheet header carries the same ring.
- **Typographic rhythm:** the first letter of the scene's lead line is set as
  a brass drop cap, chronicle-style; hover transitions unified across buttons,
  verbs, destinations and map nodes.
- **The map feels the hour:** night darkens and desaturates it, dusk warms its
  corner, winter drains the node art toward frost, a brooding sky hangs amber
  over its top edge — all driven by the existing `t-*` body classes.
- **A candle, not a spinner:** a CSS-drawn candle with a flickering flame
  (`.candle`, reduced-motion safe). It burns on a boot veil while a returning
  session fetches its first observation ("Vesnice se rozsvěcí…"), and inside
  the Sign in / Enter-the-world buttons while the request is out.
- **Console hygiene on the door:** the `EventSource` to `/api/stream` is now
  opened only once a token exists (and closed on sign-out); the landing no
  longer produces a guaranteed 403 in every visitor's console.
- Favicon (a candle, inline SVG data URI) and `theme-color` added.

`node --no-warnings --test test/onboarding.test.ts` passes (fail 0).

---

## REQUESTED — of the owner of `src/adapter/server.ts` / `src/i18n/`

1. **Nothing is needed for a `/` route alias.** The logged-out `index.html`
   is the landing; do not add a redirect. (If marketing ever wants a bare URL,
   an alias `/landing` → `index.html` would be enough.)
2. **`uiStrings()` keys (optional, tidiness):** the landing/entry strings are
   complete in `public/ui-strings.js` in both locales, so nothing is broken —
   but by the house rule the server should eventually own them. The new keys:
   `landKick landTitle landSub landFoot m1Head m1Quote m2Head m2Quote m3Head
   m3Quote signIn createAccount haveAccount authSay lblEmail lblPassword
   phEmail phPassword authHint stepIn createSay lblNick phNick lblGender
   optWoman optMan lblAttracted optMen optWomen optBoth optNobody
   attractedHint lblMind optHuman optExternal mindHint lblNature enterWorld
   lighting` — mirror them into `src/i18n/ui-strings.ts` and the `uiStrings()`
   key list whenever convenient; the client already prefers the server's
   values.
3. **`/api/world` answers 403 to a session that has just joined** (observed
   live 2026-08-29: the first `fetchNews` after `/api/join` gets 403; the next
   phase it works). The client tolerates it silently, but the return digest
   and the arc card are blind on a player's very first sitting because of it.
   If `/world` could accept a freshly joined session, the first minutes would
   be whole.
