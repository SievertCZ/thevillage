# LLM Boundary Audit: Living Village

**Audit Date:** 2026-09-01  
**Scope:** Where LLM calls occur, what data flows to them, where output becomes stored fact, and opportunities for invention  
**Status:** Complete factual tracing, no modifications  

---

## Executive Summary

**Live LLM Call Sites:** 3 (all in voice/speech layers)  
**Dead/Disabled:** 3 Qwen verbs + 1 planned Qwen soul layer  
**Primary Risk:** speech/voice layers receive needs thresholds as binary states ("hungry") when they should be beliefs  
**Worst Gaps:** Model output becomes stored word-for-word in three places without re-validation

---

## Part 1: All LLM Call Sites

### Currently LIVE (voice and speech layers)

| File:Line | Call Site | Trigger | Context | Output Storage |
|-----------|-----------|---------|---------|-----------------|
| `src/agent/voice.ts:335` | **voiceAct()** | Native character acts (socially loaded acts) | After act resolves; model asked what character says while acting | Cached in memory store, returned to observer |
| `src/agent/voice.ts:657` | **voicePlace()** | Ambient scheduler, after tick | Describes a place's atmosphere | Cached in memory store, returned to observer |
| `src/agent/voice.ts:903` | **voiceFelt()** | Ambient scheduler, after tick | Character's interior reaction to event aimed at them | Cached in memory store, returned to observer |
| `src/agent/voice.ts:993` | **voiceBargain()** | Sale/purchase event resolves | Seller speaks about price | Cached in memory store, returned to observer |
| `src/agent/voice.ts:799` | **voiceRumour()** | Ambient scheduler, after tick | Retelling a public event | Cached in memory store, returned to observer |
| `src/agent/speech.ts:254` | **speakBack()** | Player speaks to character | Character answers in real time | Cached in memory store, returned to player |
| `src/llm/qwen.ts:119` | **breatheIntoSpeech()** | Every 20 seconds (serve.ts:102) | Updates undelivered message text | **DEAD: QWEN_BASE_URL not set** |
| `src/llm/qwen.ts:180` | **spinARumour()** | Every 60 seconds (serve.ts:103) | Generates rumour text | **DEAD: QWEN_BASE_URL not set** |
| `src/adapter/server.ts:1525` | **chronicleProse()** | `/api/chronicle?prose=1` on demand | Wraps pre-ordered event list in prose | **DEAD: QWEN_BASE_URL not set** |

### Dead Code (Never Called)

| Item | Status | Why |
|------|--------|-----|
| `needsJudgment()` in native.ts | Exported, never called | Planned for LLM integration; no caller exists |
| Verb 4: **Qwen-souls** (external mind) | Designed, not implemented | Plan in docs/qwen-minds.md, no code |
| Verb 5: **Dramaturg** (suggest situations) | Designed, not implemented | Plan in docs/qwen-minds.md, no code |

---

## Part 2: Data Flow Into Each Live Call Site

### 1. voiceAct() — What character says while acting

**When:** After an act (gift, courted, hired, threatened, etc.) resolves deterministically

**What is passed to model:**

System prompt contains:
```
- Character identity: name, gender (TRAIT)
- Disposition: nature (TRAIT)
- Situation: location, company (WORLD FACT)
- What character remembers about target: 3 top memories (BELIEF)
- What character thinks they know: social_knowledge beliefs, filtered > 0.5 confidence (BELIEF)
```

Dossier from `buildDossier()`:
```typescript
self: "You are {name}, a {gender} of {age}, living in this village. {work}. Disposition: {nature}. {pressing needs}."
aboutThem: "About {listener}: {relationship feelings}."
memories: [recalled memories about listener] // 5 max
knows: [beliefs about people] // filtered by confidence > 0.5
```

**Constraints:**
- No numbers passed (line 89-90 in speech.ts: "a model that has seen a number will say the number")
- Needs converted to binary flags (lines 120-123): `if (hunger > 0.6) pressing.push('you are hungry and it is on your mind')`

**Opportunity for Invention:**
- ✓ Model told "you remember X about them" from stored memories
- ✓ Model told "you think you know Y" from belief system
- ⚠ **Problem**: No explicit constraint that model must stay silent about topics not in dossier
- ⚠ **Problem**: Model could infer facts from "you have been lonely" (needs.belonging > 0.6) → "someone must have spurned you" (FACT INVENTION)

---

### 2. voicePlace() — Atmosphere description

**When:** Ambient scheduler after tick, caches per place-state

**What is passed:**

System prompt: "Write the ATMOSPHERE of one place in a small medieval village: light, sound, smell, warmth or cold"

PlaceFacts input (line 457 in voice.ts):
```typescript
{
  placeId: ID,
  name: string,
  kind: "farm" | "mill" | "bakery" etc. (WORLD FACT)
  phase: "dawn" | "noon" | "dusk" | "night" (WORLD FACT)
  company: "nobody at all" | "one person" | "crowd" (CONVERTED from count)
  ownerName: string | null,
  ownerPresent: boolean,
  onCounter: { good: string; word: stockWord(qty) }[], // "some", "plenty" (NO NUMBERS)
  forSale: string[], // ["bread", "ale"]
  soldOut: string[],
  busy: boolean,
  crowded: boolean,
  villageHungry: boolean,
  harvestedToday: boolean,
  happenings: ["somebody worked here", "goods changed hands"] // max 3, from TRACE map
}
```

**Critical safeguards:**
- Line 686-718: placeLineIsSound() validates output:
  - ✓ Did not name a character (present names checked)
  - ✓ Did not echo the facts back
  - ✓ Did not include a digit
  - ✓ Did not name an absent good (line 728: mentionsAbsentGood checks if named good was in onCounter/forSale)

**Risk Level: LOW** — Output is heavily validated; facts are facts, not beliefs

---

### 3. voiceFelt() — Character's interior reaction to event

**When:** After an event lands on character, ambient scheduler

**What is passed:**

System: "Write one short line of {self.name}'s inner reaction to something done to them"

FeltInput:
```typescript
{
  eventId: ID,
  type: string, // event type
  rendered: string, // pre-translated event text in reader's locale
  byId: ID | null, // who did it
  times: number, // how many times this week
}
```

Relationship facts (if byId exists):
```
- familiarity, trust, affection, fear, obligation, desire (BELIEF dims)
```

**Constraints:**
- Line 890: "Never state a number, price or quantity"
- Line 891: "Do not repeat what happened; they already know"
- No dossier; only the rendered event text is given

**Risk Level: MEDIUM**
- ⚠ Model only gets "what happened" as pre-rendered text
- ⚠ No constraint against inferring facts ("If someone demanded repayment, they must need money badly" → FACT INVENTION)
- ⚠ Relationship feelings could prime model to invent history ("They make you wary" → "because they betrayed you once")

---

### 4. voiceBargain() — Seller's line about a price

**When:** Sale/purchase event resolves, ambient scheduler

**What is passed:**

System: "Say the one thing you say as the deal closes"

BargainInput:
```typescript
{
  eventId: ID,
  sort: "sale" | "wage",
  sellerId: ID,
  buyerId: ID | null,
  good: string | null,
  standing: "cheap" | "fair" | "steep", // derived from unitPrice vs reference
}
```

**What the user message contains:**
```
"You have just settled what you will pay {buyer} for a day's work, 
and the wage is {standing: cheap|steep|fair}."
```

**Critical fact:**
- Line 982: "Never state a number, a price, a wage or a sum"
- Line 976: Model is told standing as a word only ("less than the work is worth")
- No inventory, no actual coins passed

**Risk Level: LOW** — Very constrained, no numbers or facts passed

---

### 5. voiceRumour() — Retelling a claim

**When:** Public event occurs, ambient scheduler picks one to retell

**What is passed:**

System: "You are {speaker.name}. The CLAIM IS FIXED. You may not add a second accusation, a number, a date, or a new person."

Input:
```
The claim: {pre-rendered text from the deterministic gossip system}
Speaker: {character.name}, nature {character.nature}
Listener: {listener.name or nobody}
Confidence level (mapped to "hops"): 0=saw it, 1=heard once, 3=third hand
```

**Constraints (line 787-789):**
```
"The person it is about must not change. The thing they are said to have done must not change.
You may hedge it, sharpen it, name that you heard it from somebody, or lower your voice.
You may not add a second accusation, a number, a date, or a new person."
```

**Risk Level: LOW** — Claim is fixed; model changes only tone and hedge

---

### 6. speakBack() — Character answers when spoken to

**When:** Player speaks to character, real-time (game spinner visible)

**What is passed in dossier:**

```typescript
{
  name: string,
  self: "You are {name}, a {gender} of {age}... [work, disposition, pressing needs]"
  situation: "You are at {place}. It is {busy|quiet}."
  aboutThem: "About {listener}: {feelings}"
  memories: [top 5 memories about listener],
  exchange: [last 6 messages between speaker and listener, oldest first],
  knows: [beliefs about people, confidence > 0.5]
}
```

**Critical content lines (speech.ts:119-137):**
```typescript
const pressing: string[] = [];
if ((speaker.needs.hunger ?? 0) > 0.6) pressing.push('you are hungry and it is on your mind');
if ((speaker.needs.coin ?? 0) > 0.5) pressing.push('money is tight');
if ((speaker.needs.belonging ?? 0) > 0.6) pressing.push('you have been lonely');
if ((speaker.needs.safety ?? 0) > 0.5) pressing.push('you feel uneasy');
```

**THE REFERENCE VIOLATION (from task briefing):**
- Character has `food_days = 3` and no shortage (WORLD FACT)
- Code passes `needs.hunger > 0.6` as "you are hungry" (BELIEF that was WRONG)
- Model wrote repeatedly about stomach screaming with hunger (FACT INVENTION based on wrong belief)

**Risk Level: CRITICAL**
- ⚠ Needs thresholds are model-visible as binary states, not as private beliefs
- ⚠ Model instructed never to state numbers (line 229) but IS given threshold comparisons
- ⚠ No constraint: model could invent why it is hungry ("the baker cheated me again")
- ⚠ Exchange history (line 174-184) is actual message text, not beliefs

---

## Part 3: Where Output Becomes Stored Data

### Speech/Voice Output Flow

**Stored locations:**

1. **In-memory voice store only** (voice.ts lines 87-100)
   - Cache: `Map<string, VoiceLine>`
   - Max size: 2000 entries
   - Lifespan: Session lifetime only
   - **Reads as truth only if model caller treats it as truth** (does NOT re-enter world state)
   - Survives restart: NO — lost on process restart
   - Example keys: `act|eventId|locale`, `place|placeId|hash|locale`, `felt|eventId|selfId|locale`

2. **messages.text** (qwen.ts:128, UPDATE statement)
   - If `breatheIntoSpeech()` runs and QWEN_BASE_URL is set
   - Text replaced in messages table where `delivered = 0 AND spoken = 0`
   - **READS AS TRUTH BY** `/api/observe` perception when returning to sender
   - **SURVIVES RESTART:** YES — persisted in database
   - **Currently DEAD** because QWEN_BASE_URL not configured

3. **rumours table** (qwen.ts:190, INSERT statement)
   - If `spinARumour()` runs and QWEN_BASE_URL is set
   - New row: `(id, event_id, teller_id, text, tick)`
   - **READS AS TRUTH BY** `/api/world` admin view (line 1630-1637 in server.ts)
   - **SURVIVES RESTART:** YES — persisted in database
   - **Currently DEAD** because QWEN_BASE_URL not configured

### Qwen Verbs Status Table

| Verb | Function | Stored As | Persisted | Live? | Output Channel |
|------|----------|-----------|-----------|-------|-----------------|
| 1 | breatheIntoSpeech | messages.text | YES, DB row | NO | Message perceived by recipient |
| 2 | spinARumour | rumours.text | YES, DB row | NO | Admin view, belief reads |
| 3 | chronicleProse | reply.body.prose | NO | NO (HTTP body) | API response only |
| 4 | Qwen-souls | (not implemented) | — | NO | Would be intents |
| 5 | Dramaturg | (not implemented) | — | NO | Would be world objects |

---

## Part 4: The Three Worst Opportunities to Invent Facts

### #1: speakBack() - Needs as Observable States

**File:** `src/agent/speech.ts:120-123`  
**Problem:** Needs thresholds are passed as visible states, not as hidden internal pressures

```typescript
if ((speaker.needs.hunger ?? 0) > 0.6) pressing.push('you are hungry and it is on your mind');
```

**What the model sees:**
```
"Right now: you are hungry and it is on your mind"
```

**What can go wrong:**
- Model infers: "If I'm this hungry, someone must have denied me food" → CLAIMS A SOCIAL FACT
- Model infers: "Hunger this bad must mean I haven't eaten in days" → INVENTS A TIMELINE
- Model infers: "Only someone cruel would let me starve like this" → INVENTS CAUSALITY

**Why it matters:**
- This is EXACTLY the reference case from the briefing
- food_days = 3 (world truth) but needs > 0.6 (model input) → contradiction → model invents
- The conversation output becomes `messages.text` which survivor restarts
- Model output is read as a fact about the character's state by players

**Evidence of Risk:**
- The reference violation has already happened once
- The threshold passes a WORLD FACT (need level) disguised as a BELIEF
- Reconstruction from model output is attempted in no code path to verify it

**Fix Needed:** Pass needs as opaque beliefs only ("you feel driven to eat", "your stomach is insistent"), never let model see the threshold

---

### #2: voiceAct() - No Constraint on Topic Invention

**File:** `src/agent/voice.ts:283-323`  
**Problem:** Model is told "say one thing as you do it" but given only dossier, no forbidden-topic list

```typescript
const system = [
  `You are ${d.name}, one inhabitant of a small medieval village.`,
  'You have just DONE something. It is done; it cannot be undone or altered by anything you say.',
  'Say the one thing you say as you do it - a single sentence, in your own voice.',
  ...
  'Do not announce what you are doing; they can see it. Say what it MEANS to you.',
];
```

**What the model sees:**
- Dossier with memories, feelings, current needs
- Knows: "[Name] works for [Owner]", "[Name] skimmed from the till"
- Feels: "they make you wary"

**What can go wrong:**
If model receives "they make you wary" (BELIEF from relationship), it can invent reasons:
- "I'm wary because they cheated me" (not in memories)
- "I'm wary because they are the bailiff's friend" (no such bond exists)
- "I'm wary because of what happened last winter" (no such event)

**Why it matters:**
- voiceAct output becomes stored in memory voice cache (session lifetime)
- **Is read directly by `/api/observe` and shown to player as scene narration**
- Player forms beliefs about events that never happened, based on model invention
- When rumours spread (Verb 2), they start with false "facts" invented by voiceAct

**No Re-validation Path:**
- clean() function (line 282) only strips formatting
- breaksCharacter() (line 316) only checks for meta-refusals
- No fact-checker: "did this name appear in dossier?", "did I hear this claim?"

---

### #3: buildDossier() Knows Field Can Prime Invention

**File:** `src/agent/speech.ts:187-199`  
**Problem:** Claims from the gossip system are passed as "what you think you know", priming model to elaborate

```typescript
knows: socialKnowledge(world, speaker.id, 6)
  .filter((k) => k.value > 0.5)
  .map((k) => {
    if (k.kind === 'works_for' && who && other) 
      return `${hedge}${who.name} works for ${other.name}`;
    if (k.kind === 'skimmed' && who) 
      return `${hedge}${who.name} has been taking more than their share`;
    ...
  })
```

**What the model sees:**
```
"What you think you know about people here: Hal skimmed from the mill; 
[optional hedge] Petra owes Vasek money; ..."
```

**What can go wrong:**
- Model receives "Hal skimmed" (a CLAIM that could be false, spread by rumor)
- Model is told this is "what you think you know" (framed as belief)
- Model asked "what do you say to this person" can elaborate:
  - "I know what you've been doing" (assumes guilt is proved)
  - "People are talking about you" (invents who and what they're saying)
  - "Your theft is going to catch up with you" (states rumor as fact)

**Why it matters:**
- If character has low confidence belief ("you have heard that Hal skimmed") model may be told this anyway
- Model output goes to `messages.text` (if Qwen were live) OR to voice cache (now)
- When perceived by other characters, they may treat it as eyewitness testimony
- Causality edges are later written from what the world already decided, not from model invention — **but the model's wording becomes the story characters remember**

**The Critical Line:**
- speakBack() and voiceAct() are called **AFTER** action resolves
- They cannot move the story forward
- **But they can rewrite how the story is remembered**
- A false wording becomes the historical record (messages.text persists, voice cache persists within session)

---

## Part 5: Configuration Status - What Is Actually Live

### Environment Variables Checked

| Variable | Set? | Value | Effect |
|----------|------|-------|--------|
| QWEN_BASE_URL | ❌ NO | — | breatheIntoSpeech, spinARumour, chronicleProse all return null immediately |
| WORLD_LLM_URL | ❌ NO | — | Local model endpoint disabled |
| WORLD_LLM_MODEL | ❌ NO | — | Falls back to 'qwen/qwen3.6-35b-a3b' (unused) |
| WORLD_LLM_DISABLED | ❌ NO | — | Not set to '1', so fallback available |
| ANTHROPIC_API_KEY | ✅ YES | sk-ant-api03-... | Claude Opus 5 escalation path enabled for 'now' urgency |
| WORLD_CLOUD_MODEL | ❌ NO | — | Falls back to 'claude-opus-5' |

### What Is Running Now

1. **voiceAct, voicePlace, voiceFelt, voiceBargain, voiceRumour** ✅ LIVE
   - Call `ask()` in llm.ts
   - Local model (WORLD_LLM_URL) not configured → will fail
   - Falls back to Anthropic Claude if `urgency === 'now'` or if Anthropic is default provider
   - Result: Player interactions use Claude API, ambient descriptions fall back to deterministic templates

2. **speakBack** ✅ LIVE
   - Called when player speaks to character
   - Urgency: `'now'` (player is waiting)
   - Uses Claude API (Anthropic API key is set)
   - Output goes to `messages` table if delivered, else lost
   - Result: Player conversations may use model responses

3. **breatheIntoSpeech, spinARumour, chronicleProse** ❌ DEAD
   - qwenConfigured() returns false
   - All three functions return null on first line
   - No Qwen integration happens
   - Result: No undelivered message rewrites, no rumor generation, no chronicle prose

4. **needsJudgment** ❌ DEAD
   - Function exists, never called
   - No code path ever uses it
   - Result: Native cognition stays arithmetic, no LLM escalation for dilemmas

---

## Part 6: Fact Tracking - Where Model Output Becomes Persisted Truth

### Path 1: speakBack → messages.text (IF Qwen live)

Not currently active, but architecture would be:
1. `speakBack()` returns `Utterance | null`
2. Caller in reactions.ts would pass back as Reacted event text
3. `messages.text` would be set from model output
4. Persists in database
5. Read by `/api/observe` as what was said
6. **Reads as: absolute truth about what was spoken**

### Path 2: voiceAct → voice cache (CURRENTLY LIVE)

1. `voiceAct()` calls `ask()` → gets model text
2. Text cleaned with `clean()` → removes meta-text, formatting
3. Stored in `store[key]` = `{ text, source: 'model' }`
4. Cache key: `act|${eventId}|${locale}`
5. Returned by `/api/observe` in narration layer
6. **Reads as: atmospheric flourish, but treated as scene description**
7. **Does NOT re-enter world state directly**, but shapes player perception

### Path 3: voicePlace → voice cache (CURRENTLY LIVE)

Similar to Path 2:
1. `voicePlace()` returns validated VoiceLine
2. Stored with `key = place|${placeId}|${hash}|${locale}`
3. Returned by `/api/observe` for place ambience
4. Validated against PlaceFacts to prevent name/good invention
5. **Reads as: description of atmosphere**

### Path 4: rumours.text (IF Qwen live)

Not currently active:
1. `spinARumour()` generates text from event
2. Inserts row into `rumours` table with text
3. Persists in database
4. Read by `/api/world` admin view
5. **Reads as: how the village is retelling the event**
6. **Does NOT directly change world facts, but changes the story**

### Re-Entry Risk Assessment

| Storage | Persists | Re-enters as | Risk |
|---------|----------|-------------|------|
| voice cache (Act) | NO | Narration layer | LOW - cosmetic only, lost on restart |
| voice cache (Place) | NO | Narration layer | LOW - validated against facts |
| messages.text | YES | Perceived message | HIGH - persists as historical record |
| rumours.text | YES | Gossip/belief source | MEDIUM - spreads as claim, not fact |

---

## Part 7: Detailed Risk Assessment

### Speech Layer (speakBack) - CRITICAL RISK

**Threat Model:**
1. Player speaks to character
2. `speakBack()` receives dossier with needs thresholds as observable state
3. Model responds based on needs + memories + beliefs
4. Response passed to `Reacted` event
5. Event text persisted in messages or events table
6. Becomes part of character's historical record

**Specific Gaps:**
- [ ] Needs represented as binary thresholds, not abstract beliefs
- [ ] No whitelist of topics character should know about
- [ ] No fact-check against memories/beliefs for invented claims
- [ ] No separation: "this is what happened" vs "this is what I think happened"

**Example Attack (Hypothetical):**
```
Character state: hunger = 0.4, needs not mentioned in dossier
Dossier says: "Nothing much presses on you."
Listener says: "Tell me about your day."
Model generates: "I'm starving. The baker laughed when I asked for credit."
Character never saw baker, no loan exists, but model invented both.
This gets stored in messages or memory and spreads as fact.
```

---

### Voice Layer (Acts) - HIGH RISK

**Threat Model:**
1. voiceAct called after event (e.g., "Courted") resolves
2. Model told "you just made it plain you're drawn to them, they didn't turn away"
3. Model builds internal model of relationship based on feelings
4. Model elaborates on what the feeling means
5. Output cached and returned as narration

**Specific Gap:**
- [ ] No constraint: "only reference what you heard about them from my dossier"
- [ ] Relationship feelings can prime invention ("they make you wary because...")
- [ ] Model can add emotional history not in memories

**Example:**
```
Actor feels: "you do not trust them" (true from relationship dims)
Model says: "I know what you're capable of - I haven't forgotten."
But there are NO memories of anything done to actor.
Listener hears this as "they did something to me once."
```

---

### Place Descriptions - LOW RISK (WELL MITIGATED)

**Why Low Risk:**
- [ ] Heavy validation in placeLineIsSound()
- [ ] Fact-checked: no names not in present[], no goods not in onCounter/forSale
- [ ] No invented digits allowed
- [ ] Model never sees character names (by design, line 378-379)

**Remaining Gap:**
- [ ] Model could invent atmosphere that contradicts facts ("the smell of fresh bread" when forSale is empty)
- Mitigated by: line 715-716 mentionsAbsentGood() check

---

## Part 8: The Five Verbs Status

### Verb 1: breatheIntoSpeech (Speech wrapping)
- **Status:** ❌ DISABLED
- **Code:** src/llm/qwen.ts:95-135
- **When Would Run:** Every 20 seconds if QWEN_BASE_URL set
- **Triggers:** Messages where `delivered = 0 AND spoken = 0`
- **Output:** Updates `messages.text`
- **Risk:** CRITICAL if enabled (persisted rewriting of message)
- **Safeguard:** guardedLine() checks name/number invention

### Verb 2: spinARumour (Event retelling)
- **Status:** ❌ DISABLED
- **Code:** src/llm/qwen.ts:156-194
- **When Would Run:** Every 60 seconds if QWEN_BASE_URL set
- **Triggers:** Public events with salience >= 0.6 and no rumour yet
- **Output:** Inserts into `rumours` table
- **Risk:** HIGH (creates alternative version of history)
- **Safeguard:** guardedLine() checks name/number invention

### Verb 3: chronicleProse (Narrative wrapping)
- **Status:** ❌ DISABLED
- **Code:** src/llm/qwen.ts:205-218
- **When Would Run:** On-demand via `/api/chronicle?prose=1`
- **Triggers:** Pre-selected event entries
- **Output:** Returns prose in HTTP response body (not persisted)
- **Risk:** MEDIUM (shapes narrative but not stored)
- **Safeguard:** guardedLine() checks name/number invention

### Verb 4: Qwen-souls (External minds)
- **Status:** ❌ NOT IMPLEMENTED
- **Planned:** docs/qwen-minds.md line 19-21
- **Would:** Characters with `mind: 'external'` running on Qwen
- **Risk:** CRITICAL (decides character actions, would enter world state)
- **Safeguard:** Would use same observation/act grammar as external minds (Noir, humans)

### Verb 5: Dramaturg (Suggest situations)
- **Status:** ❌ NOT IMPLEMENTED
- **Planned:** docs/qwen-minds.md line 23-25
- **Would:** Daily suggestions for author API (nev

er direct action)
- **Risk:** LOW (suggestions only, author approves)
- **Safeguard:** Author API token gate, validation by world

---

## Part 9: Critical Findings Table

| Finding | Severity | Location | Impact | Current Status |
|---------|----------|----------|--------|-----------------|
| Needs thresholds passed as observable states | CRITICAL | speech.ts:120-123 | Model invents reasons for needs | LIVE IN PRODUCTION |
| voiceAct has no forbidden-topic list | HIGH | voice.ts:283-323 | Model elaborates on invented history | LIVE IN PRODUCTION |
| buildDossier includes low-confidence claims | HIGH | speech.ts:187-199 | Model treats rumors as facts | LIVE IN PRODUCTION |
| Output not re-validated against world facts | MEDIUM | All voice.ts | Invention passes through to narration | LIVE IN PRODUCTION |
| Messages.text rewrite (Verb 1) would persist invention | CRITICAL | qwen.ts:95-135 | Model output becomes historical record | DEAD (disabled) |
| Rumours table (Verb 2) can create false gossip | HIGH | qwen.ts:156-194 | Spreads model invention as village belief | DEAD (disabled) |
| needsJudgment never called | LOW | native.ts:2424 | Planned escalation path unreachable | DEAD CODE |
| Qwen-souls not implemented | CRITICAL | — | Would need full LLM-driven cognition validation | NOT IMPLEMENTED |

---

## Summary: The Boundary Violations Today

### LIVE VIOLATIONS

1. **speakBack gives model needs thresholds as facts** (CRITICAL)
   - Input: `needs.hunger > 0.6` → "you are hungry and it is on your mind"
   - Risk: Model invents cause, timeline, blame
   - Stored: messages or voice cache, persists as historical record

2. **voiceAct gives model feelings without constraint** (HIGH)
   - Input: "they make you wary" (a relationship feeling)
   - Risk: Model fills in the story of why ("you know what they did")
   - Stored: voice cache, narrated to players
   - No fact-check: name/number check only, not truth check

3. **buildDossier includes claims as beliefs** (HIGH)
   - Input: "Hal skimmed from the till" (a gossip claim)
   - Risk: Model elaborates as if proven ("I know you stole from him")
   - Stored: voice cache or messages
   - No separation: belief vs world-fact

### DISABLED VIOLATIONS

4. **breatheIntoSpeech would persist rewritten messages** (CRITICAL if enabled)
   - Would update `messages.text` with model output
   - No re-validation on read path
   - Persists across restarts

5. **spinARumour creates new "historical" retellings** (HIGH if enabled)
   - Inserts into rumours table
   - Model can invent how a fact is told
   - Spreads through gossip system

---

## Recommendations

### Immediate (Production, LIVE)

1. **speech.ts:120-123** — Remove observable states from pressing needs
   - Change: `if (hunger > 0.6) pressing.push('you are hungry...')`
   - To: Don't expose thresholds; use abstract descriptions only
   - Or: Pass the RAW value and let model interpret without knowing the threshold

2. **voice.ts** — Add fact-check for all model outputs
   - Implement: Check that every name/place/item in output was in the input brief
   - Current: guardedLine() checks name/number invention only
   - Needed: fullFactCheck() validates claims about relationships, facts, events

3. **speech.ts:187-199** — Flag low-confidence beliefs clearly
   - Change: Mark claims with confidence < 0.8 as "you have heard..."
   - Current: All passed as "you think you know"
   - Needed: Separate hedged claims from high-confidence observations

### Medium-term (If Qwen Integration Enabled)

4. **qwen.ts** — Add world-fact re-validation
   - Before persisting messages.text: fact-check against character's memories and beliefs
   - Before persisting rumours: ensure only claim shape changed, not who or what

5. **serve.ts** — Guard Qwen verbs behind explicit features
   - Only enable Verb 1-3 if world.llm_enabled = 1 AND operator approves
   - Log every model call and its output for audit

### Long-term (Architecture)

6. **Implement Verb 4 (Qwen-souls)** with same validation as external minds
   - Use observation/act grammar, not arbitrary action
   - Validate intent shape before committing

7. **Implement Verb 5 (Dramaturg)** author-only
   - Suggestions never execute; author reviews and approves
   - Model output never persists without human review

---

## Test Vectors (Unverified Hypotheticals)

These would validate the gaps if run:

1. **Needs Invention Test**
   - Set character.needs.hunger = 0.2 (low)
   - Speak to character
   - Does model say anything about being hungry?
   - Expected: No (should only appear in dossier if > 0.6)
   - Actual: Unknown (model may infer from context)

2. **Relationship Elaboration Test**
   - Create dossier with `d.affection = -0.2` (mild dislike, no history)
   - Call voiceAct with gift
   - Parse response for invented history ("I haven't forgotten what you did")
   - Expected: None
   - Actual: Unknown

3. **Claim Certainty Test**
   - Add low-confidence gossip to knows (0.55 confidence)
   - Call speakBack
   - Does model treat it as proven fact?
   - Expected: Should hedge ("I've heard...")
   - Actual: Unknown

---

## Conclusion

The LLM boundary is **partially observed but with three critical gaps in the LIVE voice/speech layers**:

1. **Needs are not beliefs** — thresholds leak to model as observable facts
2. **Outputs are not fact-checked** — only format and name validation, not truth
3. **Claims are not hedged** — gossip treated as facts without confidence marking

The Qwen integration (Verbs 1-3) is currently **disabled** and would add **critical risk** if enabled without fixes:
- breatheIntoSpeech would persist rewritten history
- spinARumour would create false gossip without world-fact validation

The planned Verbs 4-5 are **not yet implemented** but need the same fact-checking architecture before integration.

**Current risk to determinism:** LOW (voice layer is decorative, doesn't re-enter world state)  
**Current risk to player experience:** HIGH (false elaborations, invented history in narration)  
**Risk if Qwen verbs enabled:** CRITICAL (persisted facts, gossip spread, historical revision)

---

## Deliverable: Call Site Summary

### ALL CALL SITES (9 total)

| # | File:Line | Function | Trigger | Live? | Output |
|---|-----------|----------|---------|-------|--------|
| 1 | speech.ts:254 | speakBack | Player speaks to character | ✅ YES | messages or voice cache |
| 2 | voice.ts:335 | voiceAct | After act resolves | ✅ YES (cached) | voice cache |
| 3 | voice.ts:657 | voicePlace | Ambient scheduler | ✅ YES (cached) | voice cache |
| 4 | voice.ts:903 | voiceFelt | After event lands | ✅ YES (cached) | voice cache |
| 5 | voice.ts:993 | voiceBargain | After sale | ✅ YES (cached) | voice cache |
| 6 | voice.ts:799 | voiceRumour | Ambient scheduler | ✅ YES (cached) | voice cache |
| 7 | qwen.ts:119 | breatheIntoSpeech | Every 20s | ❌ NO | messages.text |
| 8 | qwen.ts:180 | spinARumour | Every 60s | ❌ NO | rumours.text |
| 9 | server.ts:1525 | chronicleProse | `/api/chronicle?prose=1` | ❌ NO | HTTP body |

### THREE WORST INVENTION OPPORTUNITIES

1. **speakBack() needs thresholds (speech.ts:120-123)** — Model sees binary "you are hungry" from continuous need value; invents why and how long
2. **voiceAct() feelings priming (voice.ts:283)** — Model told "they make you wary" without reason; elaborates on invented betrayal
3. **buildDossier() gossip as fact (speech.ts:187-199)** — Model receives low-confidence claims framed as "what you know"; elaborates as if proven

### THREE WORST PERSISTENCE RISKS

1. **messages.text rewrite (qwen.ts:128)** — Model output becomes persisted message, survives restart, read as historical truth
2. **rumours table (qwen.ts:190)** — Model output creates gossip row, persisted, spreads through belief system as alternative history
3. **Voice cache elaboration (voice.ts)** — Model-generated scene narration can be reinterpreted by future players as facts about past events

---

**End of audit. No code was modified. All findings grounded in `file:line` references and traced call paths.**
