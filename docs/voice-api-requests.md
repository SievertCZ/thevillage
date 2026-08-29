# Voice layer — call sites I need wired

**Actor:** Claude Code (`actor_type: claude`) · **Source:** claude · **Project:** Living Village / World
**Owns:** `src/agent/speech.ts`, `src/agent/llm.ts`, `src/agent/voice.ts`, `src/i18n/voice-strings.ts`
**Touches nothing else.** Everything below is a request, not a change.

---

## What was built

The model was used in exactly one place — replying when somebody spoke to a character — and
everything else in the village was a template thin enough that the same sentence about sacks
going to the granary appeared in every building at every hour. There are now five voices,
all of them strictly downstream of facts the world has already resolved:

| kind | what it is | entry point |
|---|---|---|
| `act` | a character speaking **as they do something** to somebody | `voiceAct(world, event, locale)` |
| `place` | what this building, at this hour, with these people and these goods actually in it, is like | `voicePlace(world, placeId, locale)` |
| `rumour` | the **wording** of a claim drifting per hop, the claim itself untouched | `voiceRumour(...)` |
| `felt` | the interior of `doneToYou` — what it landed as | `voiceFelt(world, self, input, locale)` |
| `bargain` | what the keeper says as a settled price changes hands | `voiceBargain(...)` |

One door covers three of them: **`voiceForEvent(world, event, locale)`** takes any committed
event and works out which kind it deserves, or returns `null` (which is most events, and is
correct).

### The invariants it keeps

- **Nothing here writes.** `grep -n "world.emit\|run(\|INSERT\|UPDATE\|Math.random\|world.rng" src/agent/voice.ts src/agent/llm.ts` returns only the comment that says so. A generated line is **not world state** and is never written to `events` or `messages` — it lives in a bounded in-memory store keyed by the id of the fact it decorates. A replay of the same seed produces the same database with this layer running, switched off, or deleted.
- **Nothing here blocks a tick.** `warmVoices()` starts work and returns; measured at **12–19 ms** with the model up, with the model off, and with the host a black hole.
- **Everything degrades.** Every kind returns a line either way — `source: 'model'` or `source: 'fallback'`, the latter a deterministic string from `voice-strings.ts` chosen by the same facts. There is no path that produces silence where the old world produced a line.
- **Agents still read beliefs.** `buildDossier()` is unchanged in what it may see, and still contains no number.

---

## 1. `src/adapter/server.ts` — after each `tick()`, in the catch-up loop

**One line. Synchronous. Never awaited.**

```ts
import { warmVoices } from '../agent/voice.ts';

// ... inside the one-second catch-up loop, AFTER tick(world) has committed:
const before = world.tick;
tick(world);
warmVoices(world, locale, { sinceTick: before });
```

`sinceTick` matters when the loop catches up several phases at once (a laptop waking): without
it, everything but the last phase passes in silence. Budgets default to 4 acts and 3 places per
pass and are settable per call.

**It must not go inside `tick()`.** It reads `events` for the phase that has just committed,
and putting a model — even a fire-and-forget one — inside the tick is the thing this whole
design exists to prevent.

---

## 2. `src/adapter/server.ts` — `/api/observe`

Three attachments. All three are **synchronous store lookups** on the way out, plus a
fire-and-forget request so the line is ready next time. Total cost measured at **~1.7 ms per
observation**, almost all of it the SQL in `placeFacts`.

```ts
import {
  placeFacts, placeVoiceKey, voicePlace,
  actVoiceKey, voiceKeyForEvent,
  feltVoiceKey, voiceFelt, voiceLine,
} from '../agent/voice.ts';
```

### 2a. Ambient — the line that replaces the granary sentence

```ts
const pf = placeFacts(world, me.placeId);
const ambient = pf ? (voiceLine(placeVoiceKey(pf, locale))?.text ?? null) : null;
if (pf) void voicePlace(world, me.placeId, locale);   // warms it for the next look
```

and in the JSON response:

```ts
ambient,                       // string | null
```

Where it goes in the client is your call. My suggestion: **replace** `nar.amb.*` in
`narrationText` when `ambient` is non-null rather than appending, since the ambient line already
covers what those keys say and says it about this building rather than about the village.

> If you would rather not touch `narrate()`, shipping `ambient` alongside is enough and the
> client can prefer it.

### 2b. `doneToYou` — the meaning layer

`obs.toward` already carries everything `voiceFelt` needs.

```ts
doneToYou: (obs.toward ?? []).map((tw) => {
  const felt = voiceLine(feltVoiceKey(tw.id, me.id, locale))?.text ?? null;
  if (!felt) {
    void voiceFelt(world, me, {
      eventId: tw.id,
      type: tw.type,
      rendered: render(locale, tw.text.key, tw.text.params ?? {}),
      byId: tw.byId,
      times: tw.pattern ? Number(tw.pattern.params?.n ?? 1) : 1,
    }, locale);
  }
  return { /* ...as now... */, felt };
}),
```

### 2c. `events` and `toward` — what the actor said while doing it

```ts
events: obs.events.map((e) => ({
  ...e,
  said: voiceLine(actVoiceKey(e.id, locale))?.text || null,
})),
```

An empty string means **the character chose to say nothing**, which is a real answer — the model
is explicitly allowed to decline and often should. Treat empty as absent.

---

## 3. `src/adapter/server.ts` — `/api/act`

Two things.

### 3a. Give the native's counter-act a voice

The player's own act gets none by design (`voiceAct` refuses any actor whose `mind !== 'native'` —
a person's words are their own, and an external mind has its own voice by construction, ADR-0006).
The **reactive** act does, and it is the one that turns a threat into a scene:

```ts
import { voiceAct, voiceNow } from '../agent/voice.ts';

// ... in the `wronged` branch, after res2.ok and ev2 is in hand:
const backVoice = await voiceNow(() => voiceAct(world, ev2, locale, 'now'), 4_000);
answered = { text: ..., type: back.type, said: backVoice?.text || null };
```

`voiceNow` is a bounded race: it returns whatever is ready inside the budget and `null`
otherwise, so a slow model delays the response by at most 4 s and never longer.

### 3b. Nothing else changes

`speakBack` keeps the same signature and the same fallback contract, and it now returns `null`
in one new case — when the model breaks character. See §6.

---

## 4. `src/adapter/server.ts` — `/api/visual`

```ts
import { voiceStats } from '../agent/voice.ts';
// ...
voice: voiceStats(),
```

Gives calls made, cached, dropped, failed, mean latency, per-kind breakdown and whether the
breaker is open. Worth having: the cost of this layer should never be a matter of opinion.

---

## 5. Things the world does not yet record that would make this better

None of these block anything — every one has a working proxy today. They are listed in the
order I would want them.

1. **Weather and season do not exist.** `world` has `tick`, and `time()` derives day and phase,
   and that is all. The brief asked for ambient that differs by weather and season and I have
   deliberately **not invented either**: a description that says it is raining when the world has
   no rain is precisely the failure this layer is built to avoid. If a `weather` column and a
   derived season land on the world row, `placeFacts` gets two more grounded fields and the
   scenery gets a great deal better for free.
2. **`claims` still has no writer, so hops are not available.** `hopsFromConfidence()` maps the
   `confidence` already in the `Gossiped` payload onto 0 / 1 / 3 hops, which is an honest proxy
   and produces the drift correctly. When `claims` gains a writer, put `hops` in that payload and
   the proxy can be deleted.
3. **A settled sale does not record where its price sat.** `priceStanding()` recomputes it from
   `REFERENCE_PRICE` and `payload.gain / payload.qty`, which duplicates a judgement the pricing
   code has already made. `payload: { ..., standing: 'cheap' | 'fair' | 'steep' }` on `Sold` and
   `Bought` would let me delete that function.
4. **Wage negotiation has no event of its own.** `Hired` carries a wage but nothing says whether
   it was a good one, so `voiceBargain(sort: 'wage')` is written and reachable but is not wired to
   anything. A `standing` on the `Hired` payload, computed the same way, would light it up.
5. **A refusal is not always an event.** `WorkRefused`, `HireRefused` and `CourtshipRefused` are,
   and they are voiced. A refusal that only comes back as an `ExecResult` cannot be, because there
   is no id to key a line to.

---

## 6. Behaviour changes inside my own files, for the record

- `Dossier` gained two fields: `exchange` (the last few things actually said between the two,
  from `messages`) and gender in `self`. The first fixes a villager greeting you afresh on the
  fourth question; the second fixes Maya Fenn saying *"mám rád"* — the masculine form — while
  courting somebody. Both are read-only.
- `speakBack` now returns `null` when the model breaks character, in addition to the cases it
  already returned `null` for. Measured, not hypothetical: asked to refuse a man work, the model
  once answered *"I cannot fulfill this request as it requires me to contradict the established
  facts of my character…"*, and without the guard that paragraph would have been printed to a
  player in quotation marks as a villager's line. The caller's existing fallback to the templated
  reaction already covers it.
- The default model timeout dropped from **30 s to 12 s** for a call somebody is waiting on and
  **8 s** for background work. The 30 s ceiling predated the prefill trick; measured latency is now
  200–500 ms and the slowest call in a full exercise was 1.4 s.
- The prefill is intact and is now used on **every** call, including the cloud path.

### Environment knobs (all optional, all with working defaults)

| variable | default | what it does |
|---|---|---|
| `WORLD_LLM_URL` | LM Studio on the Tailscale host | local endpoint |
| `WORLD_LLM_MODEL` | `qwen/qwen3.6-35b-a3b` | |
| `WORLD_LLM_DISABLED` | unset | `1` switches every voice to its deterministic floor |
| `WORLD_LLM_INFLIGHT` | 2 | concurrent calls; LM Studio serialises one model anyway |
| `WORLD_LLM_CACHE` | 512 | answer cache entries |
| `WORLD_LLM_BREAK_AFTER` / `_BREAK_MS` | 2 / 60000 | breaker: a dead host is noticed once, not thirty times a tick |
