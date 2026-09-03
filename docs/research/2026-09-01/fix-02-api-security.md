# fix-02 — HTTP layer: security and robustness

Files touched, and only these three: `src/adapter/server.ts`, `src/adapter/auth.ts`,
`src/serve.ts`. Zero dependencies added. No route renamed, no response field removed or
retyped; every change to a response body is additive.

All reproductions were run against scratch instances on ports 8811–8815 with `--db` and
`--accounts` under this scratchpad. The live world on 8787 was never touched and is still
serving (`GET http://127.0.0.1:8787/api/grammar` → 200, `http://thevillage.test/` → 200 at
the end of the work).

Line numbers below are post-fix unless marked "was".

---

## 1. CRITICAL — `/api/why` was an open door onto the truth log — **FIXED**

### What changed

- `src/adapter/server.ts:180` — new `canPerceive(world, viewerId, ev, discovered?)`.
  One rule, assembled from the two the codebase already had rather than invented:
  - private is the actor's own and nobody else's — `src/world/perception.ts:230`
    (`e.visibility !== 'private' || e.actorId === self.id`);
  - a `local` happening reaches you only where you have actually stood —
    `discoveredBy` in `src/adapter/chronicle.ts:97`, the same set the chronicle
    already uses to decide what a reader may read;
  - `public` is village-wide news by construction, and an event with no place and no
    actor is the weather (`chronicle.ts:180`), which nobody has to discover.
  - anything else — `local` today, and `institutional`, which is declared in
    `core/types.ts:492` but never emitted — takes the NARROW branch. An unrecognised
    visibility must not become village news by falling through.
- `src/adapter/server.ts:227` — `perceivableRow()`, so the broadcast's raw rows and
  `WorldEvent` can ask the same question.
- `src/adapter/server.ts:2244` — `/api/why` now resolves a session first.
  - admin account → full access, the same stance `docs/admin.md` takes for the
    dashboard ("the belief wall does not apply to the administrator"). This is load
    bearing: the only client that calls `/api/why` is the observer view in
    `public/index.html:3413`, reachable from `#obs`, which is admin-only.
  - otherwise an embodied character is required → `401 {"error":"not_embodied"}`.
  - an event the asker may not see returns **`404 {"error":"no such event"}`** — byte
    for byte what a nonexistent id returns, so the sequential id space stops being an
    oracle.
  - `server.ts:2268` — the causal chain is filtered by the same rule. A cause the
    asker could not have witnessed is simply absent, which reads as the "no edge was
    recorded" emptiness ADR-0001 already licenses.

Was: `server.ts:1870`, no token read at all, `world.event(id)` straight out.

### Before

```
$ curl -s "http://127.0.0.1:8811/api/why?event=ev_00010"     # anonymous
{"event":{"id":"ev_00010","tick":0,"type":"Rested","text":"Elara Finn rests."},"causes":[]}
```
`ev_00010` is `visibility='private'`, actor `ch_elara`. Enumerating five sequential ids
returned five private events, each with its rendered text.

### After

```
--- ANONYMOUS ---
  private (someone else) [ev_000rk Ate/private]      -> 401 {"error":"not_embodied"}
  public                 [ev_000rr Newcomer/public]  -> 401 {"error":"not_embodied"}

--- THE PLAYER (embodied, ch_p0001) ---
  own private            [ev_000rs Rested/private]   -> 200  "Probe8583 rests."
  private (someone else) [ev_000rk Ate/private]      -> 404 {"error":"no such event"}
  public                 [ev_000rr Newcomer/public]  -> 200  "Alma Pike fell into talk…"
  local, where I stand   [ev_000qq Moved/local]      -> 200  "Veska Roon left The Café…"
  local, somewhere else  [ev_000rp Moved/local]      -> 404 {"error":"no such event"}

--- BOGUS EVENT ID ---
                                                      404 {"error":"no such event"}
```

The refused answer and the nonexistent answer are identical. The legitimate player is not
blinded: their own private deed, every public event, and every local event where they have
stood all still answer 200. An admin session still reads any event and its full chain
(verified separately: admin `GET /api/why?event=<private>` → 200 with a two-deep chain).

Probe: `scratchpad/why-probe.mjs`.

---

## 2. CRITICAL — `/api/stream` was an open firehose — **FIXED**

### What changed

- `src/adapter/server.ts:95` — `Client` now carries the session (`token`) and an
  `owner` key. Was `{ res, locale }`, which is precisely why it could not filter:
  there was nobody to filter *for*.
- `src/adapter/server.ts:2294` — the route authenticates before writing a single byte.
  The session may arrive three ways: `x-world-token`, `?token=`, or the
  `lv_session` cookie. No session and no controller token → `401 {"error":"not_signed_in"}`.
- `src/adapter/server.ts:2357` — `broadcast` selects `place_id, actor_id, target_id,
  visibility` alongside the text and filters **per viewer** through `canPerceive`.
  Who the viewer is is resolved per tick, not at connect time, so a player who takes a
  body mid-stream starts receiving without reconnecting, and a session that has signed
  out resolves to nobody and receives the beat of the clock with `events: []`.
- Caps at `server.ts:103`: `MAX_STREAMS = 64` globally (`503`), `MAX_STREAMS_PER_OWNER = 4`
  (`429`). The set was previously unbounded. Sockets are dropped on both `req` and `res`
  `close`.

**The cookie, and why.** `EventSource` cannot set a header — which is the whole reason the
stream was left open — and `public/index.html:4090` opens it with no credential at all. To
avoid a contract change the client cannot absorb right now, a valid session token seen on
*any* request is mirrored into an httpOnly, `SameSite=Lax` cookie (`server.ts:667`,
helpers at `server.ts:246-278`), and **only `/api/stream` ever reads it back**. Every other
route still takes only the header or query param, so nothing else in the adapter is
reachable by cookie alone and no cross-site surface is widened. `/api/logout` clears it
(`server.ts:756`). The client's `boot()` calls `/api/me` (header) before `listen()`, so an
already-signed-in player gets the cookie in time and needs no change.

### Before

```
$ node stream-probe.mjs 8811 3 "" w.sqlite     # no token, no cookie
HTTP 200 text/event-stream
payloads=3 events=75 PRIVATE=4
  leaked: ev_0007e Ate ch_bela
  leaked: ev_00083 Ate ch_mara
  leaked: ev_0008b Ate ch_tovin
  leaked: ev_0007l Ate ch_m02
```

### After

```
$ node stream-probe.mjs 8815 2 "" w.sqlite            # anonymous
HTTP 401 application/json; charset=utf-8
body: {"error":"not_signed_in"}

$ node stream-probe.mjs 8815 2 "ses_nonsense" w.sqlite # forged token
HTTP 401 {"error":"not_signed_in"}
```

And the legitimate player is not blinded — same probe, embodied, via the **cookie** path a
browser would use:

```
listening as ch_p0002
stream via cookie -> 200
frames=2 ticks 27..28 eventsDelivered=20 leakedPrivate=0
  of 77 events in those ticks: 14 public, 14 of them delivered
  of my own 1 events: 1 delivered
```

Every public event in those ticks was delivered, the player's own event was delivered, the
rest were locals at places they had stood, and nothing private belonging to anyone else
came through. Caps:

```
  socket 1..4: 200      socket 5: 429      socket 6: 429
```

Probes: `scratchpad/stream-probe.mjs`, `stream-player.mjs`, `cap-probe.mjs`.

---

## 3. HIGH — login was a denial-of-service — **FIXED**

> This section describes the design as it *shipped*. A first attempt used a per-source
> lockout; the adversarial review in §10c showed that was both self-contradictory and
> exploitable, and it was replaced by what follows.

### What changed

Three separate things, doing three separate jobs.

**1. The hash left the request thread.** `src/adapter/auth.ts:29` — `hashPassword` is now
the callback form of `scrypt`, which runs on libuv's thread pool, so a quarter-second of
key derivation is no longer a quarter-second in which nothing else in the process happens.
This is the actual repair for the actual defect. `hashPasswordSync` (`auth.ts:38`) remains
for callers that are not serving a request.

`auth.ts:257 registerAsync` and `auth.ts:305 loginAsync` are what the adapter calls. The
synchronous `register`/`login` keep their behaviour and their signatures, sharing the
non-hash half (`registerCandidate`/`registerCommit`, `loginCandidate`/`loginFinish`),
because `test/onboarding.test.ts` calls them synchronously and `test/**` was off limits.

**2. Guessing is slowed, never refused.** `auth.ts:126 loginDelayMs` keeps a failure
record per key. Past 5 failures inside a five-minute window a key costs 250 ms more per
failure, capped at 2 s, counted against the **account** and the **source** — either alone
leaves the other half of the attack open. Only failures count and a success wipes the
slate, so typing slowly, or getting it wrong twice, costs nothing.

Nothing an attacker can name is ever refused outright, and that is deliberate. Refusing by
account hands any stranger the power to lock a player out of their own village by getting
the password wrong on purpose. Refusing by address shuts out every player at once wherever
the world sits behind a proxy that forwards no client address. A delay has neither
property: the owner still gets in with the correct password, they simply wait.

**3. The machine is protected by a bound on concurrent hashing.** `auth.ts:166-200`
(`withHash`): 4 hashes in flight, a queue of 32, and past that a `503 busy` with
`retry-after`. This refuses on *present load* rather than on who is asking, so it clears
by itself in seconds and cannot be aimed at an account or an address. It is also what
stops an unbounded queue from owning libuv's four threads indefinitely.

Two supporting changes:

- `src/adapter/server.ts:290 sourceOf` — `x-forwarded-for` is believed only under an
  explicit `--trust-proxy`, and even then only from a loopback socket. Herd's nginx does
  set the header (`~/.config/herd/config/valet/Nginx/thevillage.test.conf:26`), so behind
  that proxy the operator turns it on and the per-source key becomes the real client
  address. Without the flag it is the socket, because a header is whatever the caller
  typed. (See §10b — trusting it on loopback was a hole, not a convenience.)
- `auth.ts:313` — an unknown address pays for a decoy hash, so "the same answer whether
  the address is unknown or the password is wrong", which the file already claimed, is now
  true of the *timing* as well. Deliberate addition; see §8.

Was: `auth.ts:16` `scryptSync` on the request thread, `server.ts:402` no throttle at all.

### Before

```
  idle       : /api/grammar 200 in  118 ms
  under storm: /api/grammar 200 in 2684 ms
  storm of 20 wrong logins finished in 3059 ms; statuses: 401x20
  after      : /api/grammar 200 in   16 ms
```

### After

```
  idle       : /api/grammar 200 in  106 ms
  under storm: /api/grammar 200 in   30 ms      <-- 2684 -> 30 ms
  storm of 20 wrong logins finished in 911 ms; statuses: 401x20
  after      : /api/grammar 200 in   17 ms
```

The tick, every observe and the broadcast stay on schedule under the same storm.

**The gate slows a guesser without ever denying the owner** — and a forged
`x-forwarded-for` no longer buys a fresh bucket:

```
  8 wrong logins, each with a DIFFERENT forged X-Forwarded-For:
    #1 401 122ms  #2 120ms  #3 122ms  #4 120ms  #5 114ms  #6 114ms  #7 391ms  #8 631ms
  the owner, CORRECT password, same address, immediately after: 200 in 897 ms
```

Never a 429. The delay keeps growing to its 2 s ceiling, which puts a guesser at roughly
one attempt every two seconds against a scrypt-hashed password.

**And the machine survives a flood far past what it means to hash at once:**

```
  120 simultaneous logins -> 401x44  503x76
  /api/grammar during the flood: 383 ms
```

Before the fix, twenty was enough to freeze everything for 2.7 s; a hundred and twenty now
degrades the server to 383 ms and it keeps ticking.

Probes: `scratchpad/dos-probe.mjs`, `gate2.mjs`, `flood.mjs`.

---

## 4. HIGH — a thrown phase was silently discarded — **FIXED (halt, not retry)**

### What changed — and the justification

`src/adapter/server.ts:344-425`.

`tick()` writes as it goes and moves the clock only at its last line
(`src/world/tick.ts:244 world.advanceTick()`). A phase that threw in the middle therefore
left **half a phase on disk**, and the old handler (`server.ts:135`, was) logged the error
and then did `world.setTick(world.tick + 1)` — stepping the clock *past* work that had
never happened. Wages, starvation, spoilage, relief and births for that phase were dropped
and the day was called done.

The phase now runs inside `BEGIN IMMEDIATE … COMMIT`. On a throw it is rolled back whole
and the clock is left **standing on it**: nothing half-applied, nothing skipped.

**It is not retried, and that is a decision, not an omission.** Two reasons, both
structural:

1. A native tick is a pure function of `(state, seed)` and the rollback restores both —
   including `world.rng_state` — so a second attempt would fail in precisely the same
   place. A retry loop would only spin at once a second, forever, on the same instant.
2. The in-memory `World` has already moved on where no rollback reaches it: the per-prefix
   id counters (`engine.ts:174 counters`) and the live rng handed out ids and numbers
   during the failed attempt. A "retry" would not even be the same phase.

So the world **halts**: the catch-up interval is cleared, `halted` is recorded, and the
failure is logged once with its full stack. The process stays up deliberately — it is the
*simulation* that stops, not the server, so the world can still be read and the reason can
still be seen. This directly reverses the old comment's stance ("a world is allowed to
have a bad day"), and the new comment says so and why.

Additive surfacing: `/api/observe` gains `halted: {tick, phase, at} | null`
(`server.ts:1055`). The stack never leaves the server log — the redacting getter is at
`server.ts:433`. An interface can now tell a stopped world from a running one; a countdown
that keeps ticking while the tick never changes is the one thing worse than a halt.

Reproduced with a load-time fault injector (`scratchpad/fault.mjs`, `node:module`
`registerHooks`) that makes the consequences stage of `tick()` throw on a chosen tick.
**Nothing in the repository was modified to reproduce this.**

### Before (`LV_FAULT_TICK=6`)

```
[world] tick 6 failed: Error: injected phase fault
world.tick  -> 9              <-- stepped past it and kept going
events per tick: 4:38  5:46  6:34  7:36  8:40
```
Tick 6 has 34 events — the first half of the phase — and the second half (starvation,
livestock, spoilage, parish relief, births, debts, shocks, offices) never ran, ever.

### After (same injection)

```
[world] HALTED. Tick 6 (dusk) threw and was rolled back whole.
        The clock stands on it: no phase has been skipped and nothing is half-applied.
        Fix the cause and restart; the world resumes from tick 6.
 Error: injected phase fault …  (full stack)

world.tick  -> 6                       <-- the clock stands on it
events per tick: 4:33  5:46            <-- tick 6 wrote nothing at all
HALTED logged exactly 1 time           <-- no spin
GET /api/grammar -> 200                <-- the server still serves
GET /api/observe -> {"tick":6,"halted":{"tick":6,"phase":"dusk","at":"2026-09-01T14:25:05.266Z"}}
```

---

## 5. MEDIUM — the world was bound to every interface — **FIXED**

- `src/serve.ts:41` — `const HOST = value('host', flag('public') ? '0.0.0.0' : '127.0.0.1')`.
- `src/serve.ts:99` — passed through as `host`.
- `src/adapter/server.ts:129` — `host?: string` on `ServerOptions`.
- `src/adapter/server.ts:513` — `server.listen(opts.port, host, …)`, defaulting to
  `127.0.0.1`, and the banner now says which interface it is on — shouting when it is
  not loopback.
- The printed URLs say `127.0.0.1` rather than `localhost`: on Windows `localhost`
  reaches for `::1` first, and a world bound to one loopback family should not look
  broken because the name resolved to the other.

`--port` is untouched. The Herd proxy is `proxy_pass http://127.0.0.1:8787`
(`~/.config/herd/config/valet/Nginx/thevillage.test.conf:23`), i.e. the literal loopback
address, so it is unaffected — confirmed `http://thevillage.test/` → 200 at the end of the
work.

### Before

```
  TCP    0.0.0.0:8811    0.0.0.0:0    LISTENING
  http://10.156.103.199:8811/api/grammar -> 200      (reachable from the LAN)
```

### After

```
  TCP    127.0.0.1:8813  0.0.0.0:0    LISTENING
  http://10.156.103.199:8813/api/grammar -> 000      (connection refused)
  http://127.0.0.1:8813/api/grammar      -> 200
  banner: "Bound to 127.0.0.1 - this machine only. --public opens it to the network."
```

The opt-in still works:

```
$ node src/serve.ts --port 8814 --public
  BOUND TO 0.0.0.0 - REACHABLE FROM THE NETWORK. Everyone who can route here can knock.
  TCP    0.0.0.0:8814    LISTENING
  http://10.156.103.199:8814/api/grammar -> 200
```

---

## 6. MEDIUM — `warmVoices` warmed under a hardcoded `'en'` — **FIXED**

- `src/adapter/server.ts:419` — `for (const loc of localesInPlay()) warmVoices(world, loc, { sinceTick: before })`.
  Was `warmVoices(world, 'en', …)` at `server.ts:133`.
- `src/adapter/server.ts:338` — `localesInPlay()` returns the locales somebody has
  actually looked at the world in within the last half hour, falling back to the world's
  own configured locale (`opts.locale`) when nobody has looked yet.
- `src/adapter/server.ts:1016` — `/api/observe` records the locale it served.
- `server.ts:110-125` — the window and the map. Bounded twice over: the set can only ever
  hold locales `isLocale()` accepts (`en`, `cs`), and an entry lapses after 30 minutes so
  one visitor does not double the model bill for good.

The warm side and the read side now agree on the key. Verified by a load-time spy on
`warmVoices` (`scratchpad/spy-voice.mjs`), server started `--locale en`:

```
before any player looks:      [spy] warmVoices locale=en   (x2)
after GET /api/observe?locale=cs:
                              [spy] warmVoices locale=cs
                              [spy] warmVoices locale=cs
```

Note the fix is deliberately more than "swap `'en'` for `opts.locale`": that alone would
still miss a Czech player on a world started `--locale en`, which is the exact case in the
defect report.

---

## 7. `npm test`

Run twice: once after the six assigned fixes, and again after the review round in §10.
**Identical both times — the same 222 tests, the same 213 passes, the same nine failures in
the same nine places:**

```
run 1 (18m26s):  ℹ tests 222   ℹ pass 213   ℹ fail 9
run 2 ( 8m52s):  ℹ tests 222   ℹ pass 213   ℹ fail 9
```

**Delta: 10 → 9 failures.** No failure stack mentions `src/adapter/server.ts`,
`src/adapter/auth.ts` or `src/serve.ts`. All nine are the world's own economy:

| test file | failures | flavour |
|---|---|---|
| `test/chain.test.ts:345` | 1 | `seed 20260827: only 18 of 34 alive at day 44` — the stale seed assumption |
| `test/estate.test.ts:72,157,197` | 3 | parish store / inheritance / relief ceremony |
| `test/seasons.test.ts:242,274,317,376,824` | 5 | granary capacity, winter survival, spring coverage |

Caveat on the delta: three other agents were editing `engine.ts`, `tick.ts`,
`retention.ts`, `chronicle.ts`, `qwen.ts` and `voice.ts` while this ran, so the baseline
was moving under it. The number that is actually mine is the attribution above: **zero
failures in my three files.**

The tests that exercise the account layer all pass, including the two that bind the
behaviour I refactored:

```
✔ registration works and rejects weak input (121ms)
✔ login is refused for a wrong password and an unknown address alike (484ms)
✔ an email address never becomes world state (276ms)
✔ perception never carries an email or another character inner state (122ms)
```

That last pair is why `register`/`login` kept their synchronous signatures rather than
becoming promises: `test/onboarding.test.ts:90-113` calls them synchronously and
`test/**` was off limits this round.


---

## 7b. The admin-by-email rule (`admin.ts:67`) — assessed, not touched

`admin.ts` is not my file and its comment says the rule is deliberate ("the one account
promoted by rule"), so I changed nothing. The assessment, since it was asked for:

**It is a land grab, not an identity check.** There is no email verification anywhere in
the system. `promoteSeedAdmin` (`admin.ts:98`) promotes whichever account holds the address
`jan.zitko@sievert-consulting.cz`, and `admin.ts:122` does it lazily on that account's
first admin request — so on any accounts file that does not already contain that address,
**the first party to POST `/api/register` with it, using any password they like, becomes
the administrator.** I did this by accident on a scratch instance while testing: registered
that address with a throwaway password and immediately had the truth dashboard, the content
console and the spawn console.

**What that is worth:** `/api/admin/state` (every purse, every need, every whereabouts),
`/api/world`, `/api/character` (any inhabitant's memories, feelings, intents), the content
console, `POST /api/admin/spawn/place`, and — after my change — the `/api/why` bypass. It
is the whole world, read and write.

**Is it safe today?** On loopback, yes, and more so now that loopback is the default: the
only party who can reach the register endpoint is somebody already sitting at this machine.
And the live `data/accounts.sqlite` already holds that address with `role='admin'`
(verified read-only), so the address is taken and the grab is blocked there.

**Is it safe once the world is reachable beyond loopback?** No. The window is narrow but
it is real, and it opens exactly when someone is least likely to be watching:

- a fresh deployment, or any machine where the accounts file has not yet been created;
- `--fresh` on a host where the accounts file was also lost or moved;
- ADR-0014 makes accounts long-lived, which is what keeps the window shut in practice — so
  the failure mode is a *new* installation, which is also when `--public` is most likely to
  be used to show somebody the world.

A world started with `--public` before its owner has registered is a world whose
administrator is whoever knocks first, and the address is not a secret — it is in
`docs/admin.md`, in this repository, in plain text.

**Recommendation for whoever owns `admin.ts`** (an ADR-level decision, not a quiet patch,
because `docs/admin.md` documents the lazy promotion as intended behaviour): promote only
an account that **already exists** at startup, in `ensureAdminAccounts`, and drop the lazy
promotion at `admin.ts:122`. That keeps the convenience for the real operator — who
registers once on a machine they are sitting at, then restarts — and removes the race
entirely. Failing that, gate the lazy path behind an environment variable or a one-time
claim token, the way `WORLD_AUTHOR_TOKEN` already gates the author's door.

## 8. What I deliberately did NOT do

- **`admin.ts:67` untouched.** Assessment in the summary below; it is not my file and its
  comment says the rule is deliberate.
- **No client change.** `public/index.html` needs none: the cookie path makes the existing
  token-less `EventSource` work. See the handoff notes for the one thing a client *could*
  now do.
- **No `events(actor_id)` index.** `canPerceive` leans on `discoveredBy`, whose first
  query is `SELECT DISTINCT place_id FROM events WHERE actor_id = ?` and there is no
  index on `events(actor_id)` (`src/core/db.ts:363-365`). Measured on the live world
  (657 events) it is 0.50 ms, and `broadcast` memoises it per call across a viewer's
  several tabs — but at 100 000 events × 64 listeners it would become a real cost inside
  the tick loop. The index belongs in `src/core/db.ts`, which is not mine. **Handoff.**
- **No retry of a failed phase, and no transaction inside `tick()` itself.** Justified in
  §4. Making `tick()` transactional in `src/world/tick.ts` would be the tidier home for it,
  but that file belongs to another agent this round; wrapping it at the single call site
  in `server.ts` is behaviourally identical and stays inside my three files. **Handoff.**
- **No change to `Observation`, `TickReport` or any existing response field.** The SSE
  payload keeps its shape (`{...report, events: [...]}`); `events` is merely shorter for
  a given viewer. The client only reads `payload.tick` (`public/index.html:4091`), so it
  is unaffected either way.
- **The SSE `LIMIT 25` is still applied before filtering**, as it always was. A viewer can
  therefore receive fewer than 25 of *their* events on a very loud tick. Changing that
  would change how many events a client sees per tick, which is a behavioural change the
  brief asked me not to make; and the stream is a nudge to refresh, not a feed of record.
- **Session tokens are still non-expiring.** `sessions` has a `created_at` and nothing
  reads it. Out of scope; noted.
- **The decoy hash for unknown addresses (`auth.ts:255`) is an addition, not a repair.**
  It closes a timing oracle for which email addresses have accounts. It costs one scrypt
  per login against a nonexistent address, which the source gate bounds. Say the word and
  it comes out in one line.

## 9. Handoff notes for other agents

**Client — `public/index.html`** (nothing here is broken today; these are improvements
only the client's owner can make)

1. **`EventSource` does not reconnect after a non-200.** Per spec it fails the connection
   permanently, and `listen()` early-returns while `ES` is non-null, so a single 401 / 429
   / 503 kills a player's live updates for the life of the page — four flaky-wifi
   reconnects and they are locked out of their own stream. There is no `onerror` handler
   at all. Suggested: `ES.onerror = () => { ES = null; setTimeout(listen, 5000); };`
   The server half is done: `/api/stream` now sends a `: .` keepalive every 25 s so an
   idle socket is not reaped between phases at a real pace.
2. **`/api/observe` now returns `halted: {tick, phase, at} | null`** (additive; absent
   while all is well). When it is non-null the world has stopped advancing and the phase
   countdown is meaningless. A one-line banner would stop that reading as a frozen client.
3. The comment at `index.html:4088` ("the server answers it 403 anyway") is now true —
   it answers **401**. And `EventSource` may be opened as
   `/api/stream?locale=${LOCALE}&token=${TOKEN}` if you would rather not rely on the
   session cookie; both work.
4. Optional simplification, if you own both ends: **nothing in the client reads
   `payload.events`** — the stream is used purely as a "something changed, refresh"
   signal. Dropping the `events` array from the broadcast entirely would delete the whole
   per-viewer filtering path. I did not, because removing a field is a contract change and
   an external mind may be reading it.

**Engine and schema — not my files**

5. **`src/core/db.ts`** — add `CREATE INDEX IF NOT EXISTS idx_ev_actor ON events(actor_id, place_id);`
   `discoveredBy` does `SELECT DISTINCT place_id FROM events WHERE actor_id = ?` with no
   index behind it (`EXPLAIN QUERY PLAN` confirms a full scan; ~0.5 ms on the live world's
   657 events, ~2.3 ms on 7 200, growing linearly). It was already on `/api/known`,
   `/api/chronicle` and `/api/map`; it is now also on the tick path, once per distinct
   stream viewer per tick, and on every `/api/why`.
6. **`src/world/tick.ts`** — `tick()` is not transactional. `server.ts` now wraps the one
   call site, which is enough for the server, but `runDays` (`tick.ts:946`) and
   `src/run.ts` still get the old all-or-half behaviour on a throw. Moving
   `BEGIN IMMEDIATE`/`COMMIT` inside `tick()` and deleting my wrapper would be tidier.
7. **`src/world/engine.ts:270`** — `World.setTick()` is now dead code; its only caller was
   the "step over the wreckage" line I replaced, and its doc comment ("for when a tick has
   failed") describes behaviour that no longer exists.
8. **`src/content/validate.ts:450-461`** — `instanceCounts(db)` runs after the try/catch
   and before `RELEASE content_publish`, so a throw there leaks an open savepoint. The
   adapter no longer halts the world for it (it logs and retries next second), but the
   leak is real and belongs here.

**Tests — `test/**`, off limits this round**

9. **Nothing covers any of these six fixes.** There is no adapter or auth test file beyond
   `test/onboarding.test.ts`. Worth adding: `/api/why` 404s for a stranger and 200s for
   the actor; `/api/stream` 401s anonymously; `/api/map` 401s anonymously; `loginDelayMs`
   grows and a success clears it; a throwing tick rolls back and halts without advancing
   the clock.
10. If those tests are written, `register`/`login` can become `await`-only and the
    synchronous pair (`hashPasswordSync`, `register`, `login`, and the
    `registerCandidate`/`registerCommit` split that exists to serve both) can be deleted —
    about 45 lines. They survive today solely because `test/onboarding.test.ts:90-113`
    calls them synchronously.

**Operators**

11. `npm start` no longer listens on the LAN. Anyone reaching the world from another
    machine needs `--public` (or `--host <addr>`); read §5 first.
12. **Behind the Herd proxy, start with `--trust-proxy`.** Without it every request looks
    like it came from 127.0.0.1 and the per-source half of the login limiter collapses
    into one bucket for everybody. With it, `x-forwarded-for` is believed — which is only
    safe *because* the bind is loopback and nginx is the only thing that can reach it.

---

## 10. Second round: an adversarial review, and what it caught

Before calling this done I ran a subagent with **no context from this session** over the
diff, told to attack it. It found 29 things. Twelve mattered; two were regressions I had
introduced myself, and one was a critical hole in a route nobody had assigned me. All of
the following are now fixed and re-verified.

### 10a. NEW CRITICAL, found by the review — `/api/map` was wide open — **FIXED**

Not on my list, but in my file, and it made fix 1 half-cosmetic: `/api/map` called
`resolveCharacter` and then never checked the result, and `known` opened with `!disco`,
which is **true** when the caller has no character. So an anonymous GET returned every
place as discovered.

```
BEFORE:  $ curl -s http://127.0.0.1:8811/api/map            # no token
         nodes: 19 | discovered: 19 | people exposed: 36
         [{"place":"The Bakery","id":"ch_rike","name":"Rike Bant","mind":"native"}, ...]

AFTER:   anonymous          -> 401
         signed in, no body -> 401
         embodied           -> 200, nodes: 19 | discovered: 1 | people exposed: 2
```

That is the whole village — every place named, every inhabitant by id, name and exactly
where they were standing — handed to a stranger, and it is precisely the character ids
that `/api/why`'s hardening assumes an attacker does not have. Fixed at `server.ts:1847`
(a `401 not_embodied` guard, the same shape as every other perception route) and
`server.ts:1866-1877` (`disco` is no longer nullable, so `known` has no escape hatch left).
The bundled client only calls `/api/map` from the map tab inside the play screen, so
nothing breaks.

### 10b. CRITICAL, a regression I introduced — `x-forwarded-for` trusted from loopback

`sourceOf` believed `x-forwarded-for` "when the socket is loopback". **The same change set
made loopback the default bind**, so every socket is loopback and the header was always
believed — a header the caller writes. An attacker minted a fresh source per request and
walked straight through the rate limit, or borrowed a victim's address to spend their
allowance for them.

Fixed at `server.ts:290`: the header counts only under an explicit `--trust-proxy`
(`serve.ts:48`, `ServerOptions.trustProxy`), and even then only from a loopback socket.
Herd does set the header, so behind that proxy the operator turns it on.

```
BEFORE (by construction): a fresh `src:` key per request -> the gate never engages
AFTER:  8 wrong logins, each with a different forged X-Forwarded-For:
        #1 401 122ms  #2 120ms  ...  #7 391ms  #8 631ms   <- the delay still grows
        the owner, correct password, right after: 200 in 897 ms  (never a 429)
```

### 10c. HIGH — my own comment contradicted my own code

`auth.ts` argued at length that refusing by address is unacceptable behind a proxy that
forwards no client address — and then refused by address. The reviewer also spotted that
the strike record outlived the lockout, so one wrong password a minute would have held the
whole village at the door indefinitely.

**Redesigned, and it came out simpler.** The gate is now **delay-only and never refuses**:
past 5 failures a key costs 250 ms more each, capped at 2 s, counted per account and per
source, wiped by a success. Nothing an attacker can name can shut anybody out.

What protects the *machine* is now a separate and better-aimed thing: a bound on how many
passwords are hashed at once (`auth.ts:166-200`, `withHash`) — 4 in flight, a queue of 32,
and past that a `503 busy` with `retry-after`. It refuses on present load rather than on
who is asking, so it clears by itself in seconds and cannot be pointed at anyone. This
also answers the reviewer's separate finding that the libuv thread pool was still
unbounded behind an unbounded queue.

```
storm of 20 wrong logins : /api/grammar 30 ms during it   (was 2684 ms)
flood of 120 at once     : 401x44  503x76 ; /api/grammar 383 ms during it
                           (before: the whole server froze; now it degrades and lives)
```

`FAIL_LIMIT`, `LOCKOUT_MS`, `refuseMs` and the entire `Gate` type are gone. The fix got
smaller, not larger.

### 10d. Also fixed from the review

| what | file:line | why it mattered |
|---|---|---|
| register race | `auth.ts:239-250` | `registerAsync` awaits a hash between the `email_taken` check and the INSERT, so two concurrent registrations of one address both passed the check and the second threw a raw SQL error out of the route as a **500 with the SQL in the body**. A race that did not exist before I made it async. Now the UNIQUE constraint is caught and mapped to `email_taken`. Verified: 3 concurrent → `200`, `400 email_taken`, `400 email_taken`. |
| register gate | `server.ts:705-720` | It counted `bad_email` / `weak_password` — fumbles that never cost a hash — as brute-force strikes, and shared the `src:` namespace with login, so mistyping a registration form slowed every login from that address. Gate removed; `withHash` covers the machine. |
| cookie crash | `server.ts:270-278` | `decodeURIComponent` throws on a malformed percent-escape, and `cookieToken` runs on every request that carries a token — one corrupt `lv_session` turned an entire session into 500s. Caught: a cookie we cannot read is a cookie we do not have. |
| rollback failure | `server.ts:206-224, 370-380` | My `catch {}` around `ROLLBACK` claimed "the write is not there", which is false in the one case that matters: a failed rollback leaves the write transaction **open** on the single connection, and every later act would pile up uncommitted while the server answered as though it had saved them. `unwind()` now retries and probes; on genuine failure the process exits rather than lie. |
| begin failure | `server.ts:355-364` | A `BEGIN IMMEDIATE` that fails is not the tick's fault — `content/validate.ts` can leak a savepoint — and halting the world for it would punish a phase never attempted. Logged and retried next second instead of halting. |
| stream blinding | `server.ts:2374-2387` | `LIMIT 25` was applied **before** the per-viewer filter, so on a loud tick the 25 loudest events were picked for the whole village and a player's own quiet acts (salience ~0.2) never made the cut. Now: take the tick wide (400), weigh per viewer, then cap at 25. |
| cap order | `server.ts:2300-2308` | The global 64 was checked before the per-owner 4, so 16 accounts could fill every slot and the cap protecting the process would be doing the attacking. Per-owner first. |
| chain holes | `server.ts:2263-2274` | Filtering the causal walk node by node left a depth-2 cause attributed to an edge whose depth-1 parent had been removed. The chain is now **truncated** at the first thing the asker cannot see — "we can trace it back this far and no further", which is the answer ADR-0001 already gives for a missing edge. |
| warm budget | `server.ts:400-409` | `warmVoices` takes its budget per call, so looping over locales multiplied the model spend rather than dividing it. The allowance is now split across the live locales. |
| strike map | `auth.ts:96-115` | `sweep` could only prune by age, which is not a bound — it is a bound on how fast keys arrive. Now hard-capped, evicting least-recently-touched. |
| keepalive | `server.ts:2322-2332` | At a real pace the world goes an hour between phases; without a byte down the wire a proxy or a phone radio drops the socket silently. A `: .` comment every 25 s. |

### 10e. Review findings I did NOT act on, and why

- **"Just delete `events` from the SSE payload — no client reads it."** True, and it would
  delete ~60 lines. But removing a field is a contract change and filtering it is not, and
  the brief was explicit that `public/index.html` cannot absorb one right now. Filtering
  also leaves the field *useful* to an external mind rather than absent. Recorded as an
  option for whoever owns the client.
- **"`private` should be visible to the target too."** The reviewer is right that
  `PrivateHour` (actor = companion, target = the paying client) is shown to the target by
  `/api/act` and then 404s on `/api/why`. But `Conceived` is also private with the father
  as target, and a father does not know. Perception's rule is actor-only
  (`perception.ts:230`) and I kept it: the invariant makes leaking the worse error. The
  inconsistency is real and belongs to `/api/act`, which is arguably the too-generous one.
- **"`canPerceive` is more permissive than the chronicle for public events."** Correct —
  the chronicle additionally requires discovery for public rows. I match `/api/news`
  (`server.ts:1512`) instead, deliberately: public events are village news, and a player
  who cannot ask "why did the bailiff seize that" about a thing everyone is talking about
  has been blinded. The doc comment now names which of the two it follows.
- **Email enumeration via `register` answering `email_taken` fast.** Pre-existing, and
  removing it means refusing to tell somebody their address is already registered. Noted,
  not changed.
- **Cookies ignore ports**, so another page on `localhost:<other>` could plant
  `lv_session` and the victim's stream would then serve the *attacker's* character. Impact
  is inverted (attacker's data leaks to victim, not the reverse) and `Secure` is impossible
  over the plaintext Herd proxy. Noted.
- **`EventSource` does not reconnect after a non-200**, so any 401/429/503 kills a
  player's live updates for the life of the page. The fix is `ES.onerror` in
  `public/index.html`, which is not my file — strengthened in the handoff notes. The
  keepalive above is my half of it.
- **No regression tests for any of this.** `test/**` was off limits this round. It is the
  largest remaining gap and it is in the handoff notes.
- `setTick()` in `engine.ts:270` is now dead code (its only caller was the line I
  replaced), the missing `events(actor_id)` index, and module-scope `clients` /
  `localesSeen`: handoff notes — other people's files, or pre-existing.

---

## 11. An incident I caused, and its exact extent

While checking that the modules still loaded I ran `node -e "import('./src/serve.ts')"`.
**Importing `serve.ts` runs it** — it is the entry point, not a library — so for about
three minutes a second server process was attached to the live `data/world.sqlite`, which
I had been told not to touch. I killed it as soon as I saw it hang, then measured the
damage rather than guessing at it:

- **`world.epoch_ms` was rewritten.** `serve.ts:59-62` re-anchors an existing world's clock
  on every start. Confirmed: `epoch_ms + 14 phases` landed 2.9 minutes before I checked,
  i.e. the anchor was rewritten exactly when my import ran.
- **Nothing else changed.** `tick` is still 14 and still derives to 14 — the re-anchor
  preserves the position by construction. `phase_seconds` is 3600 = `brisk`, which is both
  the default and what the world was already on (tick 14 against a 01:00 epoch is fourteen
  unbroken hourly phases). 37 characters, 19 places, 660 events, 561 intents: the same
  world. The catch-up loop could not run — its target equalled the current tick — so **no
  phase was simulated and no row of world history was written, altered or deleted.**
- **The one real effect:** the boundary of the current phase moved. Tick 15 now falls at
  16:00:51 UTC instead of whenever it would have — a shift of up to one hour, once.
- **Not recoverable, and not worth guessing at.** `events` carries no wall-clock column, so
  the original anchor is recorded nowhere. Writing a guessed anchor would be a second
  unrequested write to the live world, so I left it alone.
- The live server process (PID 7764, still running the pre-fix build) was never
  interrupted and answered 200 throughout.

Recorded here rather than buried. It is exactly what the "never touch `data/world.sqlite`"
rule exists to prevent, and the lesson is concrete: `serve.ts` must be checked with
`node --check`, never imported.
