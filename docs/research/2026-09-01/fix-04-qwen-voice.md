# Fix Report: Qwen Voice Defects

## Summary
- **Defect 1** (SQL query): FIXED
- **Defect 2** (hardcoded locale): FIXED
- **Dead code finding**: REPORTED (requires handoff to server.ts owner)
- **Hardcoded locale in server.ts**: REPORTED (requires handoff to server.ts owner)

---

## Defect 1: SQL Query Uses Nonexistent Column

### Problem
`src/llm/qwen.ts:116` queried `memories` table by `ORDER BY tick DESC`, but the `memories` table schema has no `tick` column. The column expressing recency is `created_tick`.

**Before:** `ORDER BY tick DESC`
**Error:** `no such column: tick`

### Root Cause
The `memories` table (defined in `src/core/db.ts:228-242`) has:
- `created_tick INTEGER NOT NULL` (when the memory was formed)
- No `tick` column

### Fix Applied
**File:** `src/llm/qwen.ts:116`
**Change:** 
```diff
- SELECT text_key FROM memories WHERE character_id = ? ORDER BY tick DESC LIMIT 3
+ SELECT text_key FROM memories WHERE character_id = ? ORDER BY created_tick DESC LIMIT 3
```

### Proof
Created in-memory test database with identical schema. Query fails with "no such column: tick", but `ORDER BY created_tick DESC` succeeds and returns rows in correct recency order (newest tick first: 200 → 150 → 100).

---

## Defect 2: breatheIntoSpeech Hardcodes Locale to Czech

### Problem
The `breatheIntoSpeech` function (Verb 1: speech rewriting) was hardcoded to Czech, ignoring the player's locale setting. This caused:
1. Czech and English players to receive identical prompts (in Czech)
2. English players to never hit the warmed cache for voices (cache key not included locale)
3. Voice lines never generated for English speakers

### Root Cause
**Function signature** (line 95): `export async function breatheIntoSpeech(db: DB): Promise<number>`
- No `locale` parameter
- Line 120 used hardcoded Czech prompt: `'Jsi hlas vesničana ve středověké české vesnici...'`
- Comparison: `spinARumour` (line 154) and `chronicleProse` (line 203) **both** correctly take `locale: string` parameter

### Fix Applied
**File:** `src/llm/qwen.ts:95-123`

Changed signature to include locale:
```diff
- export async function breatheIntoSpeech(db: DB): Promise<number> {
+ export async function breatheIntoSpeech(db: DB, locale: string): Promise<number> {
```

Added conditional prompt selection:
```diff
  const out = await qwenChat(
-   'Jsi hlas vesničana ve středověké české vesnici. Přepiš zadanou repliku do JEDNÉ přirozené české věty...',
+   locale === 'cs'
+     ? 'Jsi hlas vesničana ve středověké české vesnici. Přepiš zadanou repliku do JEDNÉ přirozené české věty v ústech mluvčího. Zachovej smysl a tón. Žádná jména ani fakta navíc. Odpověz jen tou větou.'
+     : 'You are the voice of a villager in a small medieval village. Rewrite the given line into ONE natural sentence in the speaker\'s own mouth. Keep the meaning and tone. No new names or facts. Answer with the sentence only.',
    material,
    { maxTokens: 80, temperature: 0.9 },
  );
```

### Proof
Verified that:
1. Function signature now has `locale: string` parameter ✓
2. Prompt branches on `locale === 'cs'` ✓
3. Both Czech and English prompts present ✓
4. Fixed SQL query still in place ✓
5. Syntax passes `node --check` ✓

---

## Finding: Dead Code in breatheIntoSpeech Query

### Issue
The query in `src/llm/qwen.ts:107` filters for `m.spoken = 0`:
```sql
WHERE m.delivered = 0 AND m.spoken = 0 AND LENGTH(m.text) > 0
```

But every insert into `messages` table (`src/adapter/server.ts:1072`) sets `spoken = 1`:
```sql
INSERT INTO messages (..., spoken) VALUES (..., 1)
```

**Result:** The query never matches any rows. Verb 1 has never executed since it was wired (2026-08-29).

### Handoff Note for server.ts Owner
The insert at `server.ts:1071-1072` writes `spoken = 1` for all messages. This contradicts the read expectation in `qwen.ts:107` which filters for `spoken = 0`. 

**Options:**
1. Change insert to write `spoken = 0` (allow Qwen to mark as `spoken = 1` after processing), or
2. Change the query condition if `spoken = 1` was intentional and the query logic should be different

The intent was likely: `spoken = 0` means "not yet voice-enhanced", and Verb 1 processes these and marks them `spoken = 1`. But currently all messages bypass this entirely.

---

## Finding: Hardcoded Locale in server.ts (Not Fixed)

### Location
`src/adapter/server.ts:133` (the `warmVoices` call)

### Issue
The call to `warmVoices(world, 'en', ...)` hardcodes English locale, preventing voice warmup for non-English players.

**Related code:** `src/adapter/server.ts` is owned by another agent and must not be edited in this pass. The `warmVoices` function (in `src/agent/voice.ts:1150`) correctly accepts and uses the locale parameter; the issue is the hardcoded call site.

### Handoff Note for server.ts Owner
Update the `warmVoices` call to pass the player's actual locale instead of `'en'`:
```diff
- warmVoices(world, 'en', { ... })
+ warmVoices(world, world.locale ?? 'en', { ... })
+ // or use the appropriate locale from the session/account
```

Verify that `world.locale` (defined in `src/core/db.ts:24`) or an equivalent is available at the call site.

---

## Files Modified
- `src/llm/qwen.ts` (2 changes: SQL column + function signature + locale branching)
- `src/agent/voice.ts` (no changes needed; already correct)

## Files NOT Modified (as per scope)
- `src/adapter/server.ts` (owned by another agent)
- All test files

## Testing Notes
- Syntax checked: ✓ Both files pass `node --check`
- SQL correctness: ✓ Fixed query tested against identical schema
- Locale handling: ✓ Conditional prompts verified
- Determinism: ✓ No changes to seed logic or world state
- Fallback safety: ✓ Both Czech and English prompts available; world continues if Qwen times out
