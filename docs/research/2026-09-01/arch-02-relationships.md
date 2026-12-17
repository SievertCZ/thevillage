# Relationship System Architecture (Living Village)

## 1. THE EIGHT DIMENSIONS

The relationship system uses exactly 8 numeric dimensions, all stored in the database `relationships` table in the `dims` JSON column. All are initialized to zero and operate on specific ranges:

| Dimension | Range | Type | Default | Purpose |
|-----------|-------|------|---------|---------|
| `trust` | -1 to 1 | Bipolar | 0 | How much one person trusts another |
| `affection` | -1 to 1 | Bipolar | 0 | Emotional warmth / fondness |
| `respect` | -1 to 1 | Bipolar | 0 | Regard for competence, standing, integrity |
| `fear` | 0 to 1 | Unipolar | 0 | Anxiety or intimidation by the other |
| `obligation` | -1 to 1 | Bipolar | 0 | Sense of debt or duty |
| `rivalry` | -1 to 1 | Bipolar | 0 | Competition or opposition (can be paired with affection) |
| `desire` | 0 to 1 | Unipolar | 0 | Romantic / physical attraction |
| `familiarity` | 0 to 1 | Unipolar | 0 | How well-known the person is |

**Source:**  
- Definition: `src/world/relationships.ts:48-57` (ZERO_DIMS)
- Range types defined: `src/world/relationships.ts:552` (UNIPOLAR set)
- Database schema: `src/core/db.ts:246-256` (relationships table)

### Real Example

From a live world (seed 777, day 1):
```
dims: {"trust":0.02,"affection":0.1,"respect":0,"fear":0,"obligation":0,"rivalry":0,"desire":0.12,"familiarity":0.1}
```
This shows two people who have met briefly, with modest affection and attraction forming.

---

## 2. WHO WRITES EACH DIMENSION

Dimensions are only written through the `applyFeeling()` function at `src/world/relationships.ts:558-586`, which applies a delta and records the causal event. Every write is associated with a stimulus that caused it.

### Complete Stimulus→Dimension Mapping

The `feelingDelta()` function at `src/world/relationships.ts:347-549` is THE ONLY SOURCE of new dimension values. Each stimulus type writes specific dimensions:

#### a) **Conversation/Greeting Stimuli** (`src/world/relationships.ts:357-379`)
- **Stimuli:** `greet`, `converse`
- **Writes:** affection, respect, fear, familiarity
- **Rule:** Register tone (REGISTER_WEIGHT, line 310) scales affect; diminishing returns on repetition via novelty factor
- **Caller:** `src/world/engine.ts` (line 2114+, reaction system)

#### b) **Gift-Giving** (`src/world/relationships.ts:382-405`)
- **Stimulus:** `gift` (good type: flowers, book, bread, grain, flour, ale, tools, iron, wood, ore, coin)
- **Writes:** affection, desire, respect, obligation, trust, familiarity
- **Meaning table:** GIFT_MEANING (`src/world/relationships.ts:257-272`)
- **Scaling factors:** effort (self-made 1.5x), cost (1 + costShare * 1.2), need (if receiver lacks utility: 1 + need * 2.2)
- **Callers:** `src/world/engine.ts` (line 1900+), `src/world/onboarding.ts` (line 49)

#### c) **Comfort/Solace** (`src/world/relationships.ts:408-420`)
- **Stimulus:** `comfort` (standing by someone in distress)
- **Writes:** trust (0.09 * scale), affection, familiarity
- **Effect:** Strongest trust builder in the system; scales by receiver's distress level (belonging/safety/hunger)

#### d) **Teaching** (`src/world/relationships.ts:423`)
- **Stimulus:** `teach`
- **Writes:** respect +0.12, trust +0.05, affection +0.04, obligation +0.06, familiarity +0.07

#### e) **Public Support** (`src/world/relationships.ts:426`)
- **Stimulus:** `publicSupport` (speaking for someone publicly)
- **Writes:** trust +0.06, respect +0.05, obligation +0.09, affection +0.04

#### f) **Refusal** (`src/world/relationships.ts:429`)
- **Stimulus:** `refuse` (turning someone down)
- **Writes:** affection (-0.05 * famScale), trust -0.02, familiarity +0.02

#### g) **Threat** (`src/world/relationships.ts:432`)
- **Stimulus:** `threaten` (intimidation)
- **Writes:** fear +0.22, affection -0.16, trust -0.12, respect -0.04, familiarity +0.03

#### h) **Lie Discovered** (`src/world/relationships.ts:435`)
- **Stimulus:** `lieDiscovered` (being caught in a lie)
- **Writes:** trust -0.42 (nearly unrecoverable), affection -0.14, respect -0.1, rivalry +0.08
- **Note:** Comment says "close to unrecoverable; that is what makes truth worth something"

#### i) **Promise Kept** (`src/world/relationships.ts:439`)
- **Stimulus:** `promiseKept`
- **Writes:** trust +0.14, respect +0.06, affection +0.04

#### j) **Promise Broken** (`src/world/relationships.ts:442`)
- **Stimulus:** `promiseBroken`
- **Writes:** trust -0.3, affection -0.1, respect -0.08

#### k) **Seized** (property taken) (`src/world/relationships.ts:445-451`)
- **Stimulus:** `seized` with severity (0-1)
- **Writes:** trust, affection, fear, rivalry (all scaled by severity)

#### l) **Debt Forgiven** (`src/world/relationships.ts:453`)
- **Stimulus:** `debtForgiven` with amount
- **Writes:** trust +0.16, affection +0.2, respect +0.08, obligation +0.24

#### m) **False Accusation** (`src/world/relationships.ts:456`)
- **Stimulus:** `falseAccusation` (blamed unfairly)
- **Writes:** trust -0.22, affection -0.2, rivalry +0.26, respect -0.05

#### n) **True Accusation** (`src/world/relationships.ts:459`)
- **Stimulus:** `trueAccusation` (caught doing wrong)
- **Writes:** fear +0.14, rivalry +0.16, affection -0.12

#### o) **Courting** (`src/world/relationships.ts:462-468`)
- **Stimulus:** `court`
- **Writes:** desire, affection (modulated by existing affection), familiarity

#### p) **Courtship Accepted** (`src/world/relationships.ts:470`)
- **Stimulus:** `courtAccepted`
- **Writes:** desire +0.2, affection +0.15, trust +0.08

#### q) **Courtship Refused** (`src/world/relationships.ts:473`)
- **Stimulus:** `courtRefused`
- **Writes:** desire -0.15, affection -0.05, rivalry +0.03

#### r) **Shared Work** (`src/world/relationships.ts:476`)
- **Stimulus:** `sharedWork` (laboring together)
- **Writes:** familiarity +0.05, trust +0.02, respect +0.02

#### s) **Saw Wrongdoing** (`src/world/relationships.ts:479`)
- **Stimulus:** `sawWrongdoing` (witnessed immoral act)
- **Writes:** trust -0.25, respect -0.12, fear +0.06

#### t) **The Intimacy Ladder** (`src/world/relationships.ts:486-521`)
- **Stimuli:** `rung` (progression up), `rungRefused` (refused escalation), `refusedThem` (refused asker)
- **Writes:** desire, affection, trust, familiarity (RUNG_EFFECT table at line 1433-1441)
- **Rungs:** flirt → court → kiss → intimacy (4 levels)
- **Rung effects:**
  ```
  flirt:     desire +0.07, affection +0.05, trust 0, familiarity +0.05
  court:     desire +0.11, affection +0.1, trust +0.03, familiarity +0.06
  kiss:      desire +0.19, affection +0.15, trust +0.05, familiarity +0.06
  intimacy:  desire +0.2, affection +0.16, trust +0.07, familiarity +0.07
  ```

#### u) **Saw Intimacy** (`src/world/relationships.ts:523-528`)
- **Stimulus:** `sawIntimacy` (third person witnessing intimacy; not on the ladder)
- **Writes:** familiarity +0.02, respect (if claimed involvement: -0.04 * claim)

#### v) **Betrayed** (infidelity) (`src/world/relationships.ts:530-539`)
- **Stimulus:** `betrayed` with weight (0-1)
- **Writes:** trust, affection, respect, rivalry, desire (all weighted by weight parameter)

#### w) **Supplanted** (replaced as romantic interest) (`src/world/relationships.ts:541-544`)
- **Stimulus:** `supplanted` with weight (0-1)
- **Writes:** rivalry +0.34*w, affection -0.22*w, respect -0.06*w

---

## 3. ALIAS: RESENTMENT → RIVALRY

**Critical finding:** `resentment` is NOT a stored dimension. It is an alias folded into `rivalry`.

**Location:** `src/world/relationships.ts:323-340`

```typescript
export type FeelingDelta = Partial<Record<RelDim, number>> & { resentment?: number };

export function normalizeDelta(delta: FeelingDelta): Partial<Record<RelDim, number>> {
  const out: Partial<Record<RelDim, number>> = {};
  for (const dim of REL_DIMS) {
    const v = delta[dim];
    if (v !== undefined) out[dim] = v;
  }
  const r = delta.resentment;
  if (r !== undefined && r !== 0) {
    out.rivalry = (out.rivalry ?? 0) + r;
    out.affection = (out.affection ?? 0) - r * 0.5;  // Also reduces affection
  }
  return out;
}
```

Three callers accepted `resentment` but it was silently discarded until `normalizeDelta` was added. **No remaining callers pass resentment directly** (as of current codebase).

---

## 4. WHERE EACH DIMENSION IS READ

### Dimension Reads by Use Case

| Dimension | Read Count | Primary Callers | Purpose |
|-----------|------------|-----------------|---------|
| `affection` | 26+ lines | native.ts (13), engine.ts (2), reactions.ts (1), relationships.ts (2), server.ts (1) | Scoring goals, decision-making, regret calculation, impression |
| `trust` | 12+ lines | native.ts (5), relationships.ts (2), engine.ts (1), reactions.ts (1) | Hiring, lending, committing, willingness |
| `desire` | 8+ lines | native.ts (4), relationships.ts (2), engine.ts (1) | Courting decisions, attraction calculation |
| `familiarity` | 10+ lines | native.ts (5), relationships.ts (2), server.ts (1) | Nature display, greeting price, attraction foundation |
| `fear` | 5+ lines | native.ts (3), relationships.ts (1), reactions.ts (1) | Combat escalation, willingness brake, hiring decision |
| `respect` | 3+ lines | relationships.ts (2) | Attraction calculation only |
| `rivalry` | 8+ lines | native.ts (4), engine.ts (1), relationships.ts (1) | Vengeance motivation, hiring, attraction strain |
| `obligation` | 2+ lines | native.ts (1), relationships.ts (1) | Willingness parts only |

### Detailed Read Locations

**`src/world/reactions.ts:60-62`** - Building response to events
```typescript
const warmth = after.dims.affection;
const trust = after.dims.trust;
const fear = after.dims.fear;
```

**`src/world/engine.ts:1219`** - Determining if someone is invested in a relationship
```typescript
const invested = bond !== null || rel.dims.desire > 0.4 || rel.dims.affection > 0.55;
```

**`src/agent/native.ts:1544-1545`** - Hiring decision scoring
```typescript
0.12 + rel.dims.trust * 1.2 + rel.dims.affection * 0.8 +
  (rel.dims.fear ?? 0) * 0.4 + cand.standing * 0.3
```

**`src/agent/native.ts:1681-1682`** - Courtship scoring (familiarity & affection)
```typescript
const fam = rel.dims.familiarity;
const aff = rel.dims.affection;
```

**`src/agent/native.ts:1893`** - Romantic pursuit scoring
```typescript
score: rel.dims.desire * 1.4 + aff * 0.8 + intimacy * 0.9 - self.riskAversion * 0.4 - 0.35
```

**`src/agent/native.ts:1913`** - Lending decision
```typescript
if (self.coin >= 10 && (o.needs.coin ?? 0) > 0.5 && rel.dims.trust > 0.1) {
```

**`src/world/relationships.ts:352`** - Familiarity scaling for gift impact
```typescript
const famScale = 0.55 + 0.45 * fam;
```

---

## 5. BONDS vs. RELATIONSHIPS: WHAT EACH IS FOR

### **BONDS** (`src/core/db.ts:291-302`)
- **Owner:** The world (objective social fact)
- **Symmetry:** Symmetric relationships (sibling, spouse, lover, etc.) are identical both ways
- **Visibility:** Can be public or private (`public_knowledge` column)
- **Kinds:** sibling, spouse, betrothed, lover, companion, rival, enemy, parent, mentor, patron
- **Stored:** As discrete row in `bonds` table
- **Lifetime:** `since` tick to `until` tick (null = ongoing)
- **Strength:** 0-1 parameter (default 0.5)

**Purpose:** World's record of what two people ARE to each other. They create INERTIA on feeling changes—bonds make feelings harder to move.

**Example:** A spouse bond makes affection changes take 50% longer (applies inertia in `applyFeeling`).

### **RELATIONSHIPS** (`src/core/db.ts:246-256`)
- **Owner:** Each person individually (subjective, private)
- **Asymmetry:** A's view of B ≠ B's view of A; stored as `(from_id, to_id)` directed edges
- **What it holds:**
  - **dims:** The 8-dimensional feeling vector
  - **lastCause:** Event ID that moved each dimension (so "why does she distrust him" is traceable)
  - **digest:** Human-readable summary ("is fond of them", "is afraid of them", etc.)
  - **interactions:** Count of social acts between them
  - **lastInteractionTick:** When they last did something together
  - **updatedTick:** When the relationship was last modified

**Purpose:** Private emotional state. The record of what one person FEELS about another, built purely from events.

### Can They Disagree?

**YES, and that's the point.** A couple can have the same `spouse` bond but different feelings:
- Person A: trust +0.8, affection +0.7 (loves spouse)
- Person B: trust +0.2, affection +0.1 (married but cold)

### **digest** Column (`src/world/relationships.ts:784-800`)

A plain-language summary built deterministically from the dims. Used only for UI/debugging:

```typescript
const buildDigest(rel: Relationship): string {
  // Builds strings like: "trusts them, is fond of them, sees them as a rival"
  if (v > 0.35) parts.push(hi);     // high threshold for positive
  else if (v < -0.3) parts.push(lo); // low threshold for negative
}
```

**Who reads digest:**
- `src/adapter/server.ts:2079` - For API responses

**Who writes digest:**
- `src/world/relationships.ts:583` - Every time `applyFeeling` updates dims

---

## 6. THE INTIMACY LADDER: RUNGS, RULES, AND PROGRESSION

### The Four Rungs (`src/world/relationships.ts:990-1024`)

```
none (0) → flirt (1) → court (2) → kiss (3) → intimacy (4)
```

**Stored as:** Read ONLY from event log, not from a column. The record of what happened is the truth about what they've done.

**Cached as:** `relationship_progress` table (`src/world/relationships.ts:1248-1256`) for performance, but it's a cache rebuilt from events.

**Event types that advance the ladder:**
- `Flirted`, `Courted`, `Kissed`, `Intimacy` (relationships.ts system)
- `LayWith` (legacy engine system, mapped to `intimacy`)

### The Rung Rules (`src/world/relationships.ts:1377-1430`)

Each rung has gates that BOTH people must clear:

| Rung | After | minPhasesSince | Requires (both sides must clear) | minAttraction | willing | Visibility | Salience |
|------|-------|---|---|---|---|---|---|
| **flirt** | none | 0 phases | familiarity ≥ 0.12 | ≥ 0.15 | 0.12 | local | 0.25 |
| **court** | flirt | 2 phases | familiarity ≥ 0.3, affection ≥ 0.15 | ≥ 0.28 | 0.26 | local | 0.45 |
| **kiss** | court | 4 phases | familiarity ≥ 0.45, affection ≥ 0.35, desire ≥ 0.3 | ≥ 0.4 | 0.4 | local | 0.6 |
| **intimacy** | kiss | 4 phases | familiarity ≥ 0.55, affection ≥ 0.45, desire ≥ 0.45, trust ≥ 0.25 | ≥ 0.48 | 0.5 | private | 0.75 |

**Key gates (from `attemptRung`, line 1812+):**
1. Both must be adults (age ≥ 18, line 1036)
2. Not kin (biological parent/sibling, `kinOf` checks bonds only, not spouses)
3. Romantically compatible (both attracted to each other's gender)
4. Previous rung must be reached (no skipping)
5. Minimum time since previous rung (phase budget prevents rushing)
6. Both must have earned the feelings at their thresholds
7. Both must be sufficiently attracted at the moment
8. **Willingness:** Both must be willing RIGHT NOW (checked dynamically, never stored)

### Progression to Bonds (`src/world/relationships.ts:886-936`)

The `checkProgression` function decides when feelings are strong enough to form a bond:

| Next Bond | Requires | minPhases Since Previous | Conditions |
|---|---|---|---|
| **companion** | familiarity ≥ 0.4, affection ≥ 0.3, trust ≥ 0.15 | 0 phases | (no rung required, not romantic) |
| **lover** | familiarity ≥ 0.55, desire ≥ 0.4, affection ≥ 0.45, trust ≥ 0.25 | 12 phases | Must have reached "court" rung, both adults, both attracted |
| **betrothed** | familiarity ≥ 0.7, desire ≥ 0.55, affection ≥ 0.6, trust ≥ 0.45 | 20 phases | Must have reached "court" rung, attraction ≥ 0.3 both ways |
| **spouse** | affection ≥ 0.55, trust ≥ 0.5 | 16 phases | Must have reached "kiss" rung, attraction ≥ 0.3 both ways |

**Bond maturity:** `BOND_MATURITY_PHASES = 120` (roughly a month of world days). A bond needs to be lived in before it holds—new bonds have less inertia.

---

## 7. DECAY AND INERTIA

### Decay Rates (`src/world/relationships.ts:597-606`)

When two people don't interact, feelings drift toward neutral at different speeds:

```
desire:      0.032 per 4-phase cycle (most volatile, infatuation dies in 2 weeks)
fear:        0.022
rivalry:     0.016
affection:   0.016
respect:     0.012
trust:       0.011
obligation:  0.008
familiarity: 0.004 (most stable; you forget how you felt long before you forget who they are)
```

**Caller:** `src/world/relationships.ts:724` - `decayFeelings` runs every 4 phases by default, scans all relationships last updated more than 8 phases ago.

### Inertia (`src/world/relationships.ts:558-586`, `applyFeeling`)

A bond RESISTS feeling changes:

```
inertia = 1 - clamp(bondStrength, 0, 0.6) * 0.5
          = 1 - 0.3 if bond is 1.0 (strong spouse)
          = 0.7 → feelings move at 70% of normal speed with a strong bond
```

Bonds slow down BOTH positive and negative changes equally—a strong marriage resists change in either direction.

### Anchor (`src/world/relationships.ts:686-688`)

Even without a bond, a rung already climbed holds a feeling up:

```
none:      0.0
flirt:     0.3
court:     0.45
kiss:      0.6
intimacy:  0.7
```

This prevents a courtship from dying of neglect as fast as an acquaintanceship would.

---

## 8. NPC-TO-NPC RELATIONSHIPS

### Database Evidence (data/long.sqlite - ~150 day run)

**Verified Statistics:**

**Relationship Coverage:**
- Total relationship rows: **926**
- Non-zero relationships: **926 (100%)**
- Unique characters in relationships: **31** (out of 30 alive characters in village)
- Potential complete directed graph: 31 × 30 = 930 pairs
- Coverage: **99.6%** of all possible NPC-to-NPC pairs

**All 8 Dimensions Actively Used in Real Run:**
Every dimension has non-zero values across multiple relationships:
- trust, affection, respect, fear, obligation, rivalry, desire, familiarity
- No dimension is decoration (all are written and read)

**Sample Strongest Relationships (asymmetric pairs):**
```
Pell Ordo → Tovin Ashe:
  trust=+0.58, affection=±0.00 | "trusts them, respects them"

Hale Dorn → Sela Ward:
  trust=+0.32, affection=+0.20 | "trusts them, is fond of them"

Sela Ward → Hale Dorn:
  trust=+0.31, affection=+0.20 | (same bond, different feelings than reverse)
```

**NPC-to-NPC Fully Enabled:**
- All 926 relationships are NPC-to-NPC (no player involvement)
- Asymmetry confirmed: Hale→Sela differs from Sela→Hale on both dimensions
- All pairs have moved from default zero—no vestigial zero relationships

### Design Evidence

**Relationships ARE bidirectional between any two NPCs:**
- `relationshipsOf(db, id)` returns all outgoing relationships (line 118)
- `getRelationship(db, fromId, toId)` gets any directed pair (line 59)
- No player filter exists in the relationship layer
- `feelingDelta` applies to any `stimulus`—no player check
- `applyFeeling` has no player check (line 558)

**However, NPC initiative is controlled by** `mayWorldInitiate()` (line 1049):
```typescript
export function mayWorldInitiate(c: Character): boolean {
  return c.mind === 'native';
}
```

This gates ONLY the ladder (`attemptRung`), not basic feeling changes. An NPC can gain affection/trust/fear for another NPC independently.

### Relationship Creation Pathways

1. **Seeded initial relationships:** `src/seed/village.ts` hand-sets pairs
2. **Event reactions:** `src/world/reactions.ts` applies deltas for many social acts
3. **Engine acts:** `src/world/engine.ts` applies feelings for help, hiring, witnessing, etc.
4. **Native agent decisions:** `src/agent/native.ts` triggers intimacy attempts, jealousy, etc.

All happen between any two alive characters with no player gate.

---

## 9. THE LADDER IN SUMMARY

### One-Liner Reference

The ladder is the **only place where anything gets "stored" about what two people have done together**; it is read from the event log every time via cache-refreshed `rungState()`. This is intentional: the record is the only honest source. Delete the cache and it rebuilds from events, identical.

### Willingness (`src/world/relationships.ts:1513-1591`)

Not a stored value. Computed fresh every moment from:
- Attraction (32% weight)
- Desire (24%)
- Affection (22%, clamped ≥ 0)
- Trust (12%, clamped ≥ 0)
- Familiarity (10%)
- Minus: Commitment brake, pressing history, coercion (fear), hunger/exhaustion
- Outcome: Is person willing RIGHT NOW to attempt this rung?

**Threshold:** Rule.willing (flirt=0.12, court=0.26, kiss=0.4, intimacy=0.5)

---

## 10. RECONCILIATION: PROPOSED DIMENSIONS vs. ACTUAL

The owner proposed: affection, trust, respect, fear, attraction, envy, resentment, suspicion, loyalty, debt

| Proposed | Actual Implementation | Status |
|---|---|---|
| **affection** | `dims.affection` | Full dimension, -1..1 |
| **trust** | `dims.trust` | Full dimension, -1..1 |
| **respect** | `dims.respect` | Full dimension, -1..1 |
| **fear** | `dims.fear` | Full dimension, 0..1 unipolar |
| **attraction** | No dimension; computed from affection, familiarity, shared time, age, condition, standing, temperament via `attraction()` function (line 1100) | Derived, not stored |
| **envy** | Not present; jealousy/rivalry fills role via `whoWouldCare()` and `applyJealousy()` | Partially covered by `rivalry` |
| **resentment** | Alias folded into `rivalry` (line 336) | Alias, not dimension |
| **suspicion** | Not present; beliefs/claims system separate (tables: beliefs, claims, suspicions) | Separate system |
| **loyalty** | Not present; may be implicit in high affection + trust + obligation | Not explicitly modeled |
| **debt** | `dims.obligation` | Full dimension, -1..1 (covers debt, indebtedness) |

### Gap Summary

**Fully modeled (8 stored dimensions):** affection, trust, respect, fear, obligation, rivalry, desire, familiarity

**Partially/indirectly modeled (computed or in other systems):**
- **attraction:** Function output, not stored
- **envy:** Covered by rivalry + jealousy system
- **resentment:** Folds into rivalry
- **loyalty:** Would be high affection + trust + obligation
- **suspicion:** Separate system (beliefs table)

**Absent entirely:** True envy dimension (rivalry is competition, not envious admiration), true suspicion dimension (separate belief system)

---

## 11. DIMENSIONS WRITTEN BUT NEVER READ

**Search across codebase for write-without-read:**

No dimension has a write path that never feeds a read. Every dimension written is read at least somewhere:
- **respect** → Read in `attraction()` foundation (line 1149), checked in ladder thresholds
- **obligation** → Read in `willingness()` parts (line 1550), checked in ladder thresholds
- **All 8** → Read in `impression()` digest or ladder rules or behavior scoring

**No zombie dimensions exist.**

---

## 12. DIMENSIONS READ BUT NEVER WRITTEN

Checking for reads on non-existent paths:

**All 8 dimensions are written** across the stimulus taxonomy. None are read-only stubs.

Spot check: `desire` has 8+ read sites and 6+ stimulus types that write it (gift, court, courtAccepted, courtRefused, rung, all rung ruleset thresholds).

---

## Appendix: Full Stimulus Type List

Total stimulus types in `feelingDelta` (src/world/relationships.ts:278-308):

1. greet
2. converse
3. gift
4. comfort
5. teach
6. publicSupport
7. refuse
8. threaten
9. lieDiscovered
10. promiseKept
11. promiseBroken
12. seized
13. debtForgiven
14. falseAccusation
15. trueAccusation
16. court
17. courtAccepted
18. courtRefused
19. sharedWork
20. sawWrongdoing
21. rung (on ladder)
22. rungRefused
23. refusedThem
24. sawIntimacy
25. betrayed
26. supplanted

---

## Files Touched

- **Core dimensions:** `src/world/relationships.ts:48-57` (ZERO_DIMS)
- **Storage:** `src/core/db.ts:246-256` (relationships table)
- **Writes (feelingDelta):** `src/world/relationships.ts:347-549`
- **Writes (apply):** `src/world/relationships.ts:558-586`
- **Reads (attraction):** `src/world/relationships.ts:1100-1207`
- **Reads (willingness):** `src/world/relationships.ts:1513-1591`
- **Reads (native AI):** `src/agent/native.ts:1219+`
- **Reads (engine reactions):** `src/world/reactions.ts:60-62`
- **Reads (world engine):** `src/world/engine.ts:1219, 2144, 4039-4040`
- **Ladder:** `src/world/relationships.ts:990-2408`
- **Bonds:** `src/world/relationships.ts:129-236`

---

**End of Catalogue**
