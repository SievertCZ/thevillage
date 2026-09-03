// Persistence.
//
// SQLite on purpose: one experimental world, zero configuration, the file can
// be handed to a colleague and inspected with ordinary tools. Postgres and
// pgvector become worth it once there is more than one world.

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = DatabaseSync;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS world (
  id           INTEGER PRIMARY KEY CHECK (id = 1),
  name         TEXT NOT NULL,
  seed         INTEGER NOT NULL,
  tick         INTEGER NOT NULL,
  rng_state    INTEGER NOT NULL,
  llm_enabled  INTEGER NOT NULL DEFAULT 0,
  locale       TEXT NOT NULL DEFAULT 'en',
  grammar_ver  TEXT NOT NULL DEFAULT '0.1.0',
  -- World time is anchored to the real clock: the current tick is derived from
  -- how long the world has existed, so it keeps proper time across restarts
  -- and can be paced slowly enough to actually play. See src/world/clock.ts.
  -- Public money, kept apart from the bailiff's own purse so that a bailiff who
  -- confuses the two is a story the village can tell about him.
  treasury      REAL NOT NULL DEFAULT 0,
  last_levy_tick INTEGER NOT NULL DEFAULT -999,
  epoch_ms     INTEGER NOT NULL DEFAULT 0,
  phase_seconds INTEGER NOT NULL DEFAULT 3600,
  created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS places (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  kind       TEXT NOT NULL,
  -- Which settlement this place belongs to. Walking about inside one costs
  -- nothing; going to another is a journey. Counting doorways made crossing
  -- the village cost half a day. See ADR-0013.
  region     TEXT NOT NULL DEFAULT 'village',
  owner_id   TEXT,
  toll       REAL NOT NULL DEFAULT 0,
  work_slots INTEGER NOT NULL DEFAULT 0,
  -- How far this building has been improved. Output scales with it, and every
  -- step costs coin, materials and somebody's labour.
  level      INTEGER NOT NULL DEFAULT 1,
  -- WHAT THE LAND HAS LEFT.
  --
  -- A farm, a wood and a mine take nothing in and give grain, timber and ore
  -- out, so for a long time they turned labour into food from nothing and
  -- without limit: sixty days produced fifteen hundred sacks for thirty-one
  -- people. Capping the number of hands did not help - the hands were never
  -- the scarce thing. The land is.
  --
  -- So natural ground now holds a standing crop. You harvest what is there,
  -- and it comes back at its own pace, which is the oldest constraint there
  -- is and the reason anybody ever had to think about next year.
  -- HOW MUCH GROUND. A field is not a machine with a rate; it is an acreage,
  -- and it bears about a hundred sacks a hectare over a growing season and
  -- nothing at all over a winter. Clearing another hectare costs stone, timber
  -- and a fortnight of somebody's paid labour.
  hectares    REAL NOT NULL DEFAULT 0,
  yield_pool  REAL NOT NULL DEFAULT 0,
  yield_regen REAL NOT NULL DEFAULT 0,
  yield_cap   REAL NOT NULL DEFAULT 0
);

-- A PUBLIC COMMISSION.
--
-- Taxation removed coin from purses and public works destroyed it, so the
-- money supply could only ever shrink: over two hundred days the village
-- deflates to nothing. A parish that spends is not a furnace. It is an
-- EMPLOYER - it buys materials from whoever has them and pays whoever does
-- the work, and the coin it collected comes back out into the same hands it
-- came from.
--
-- So the treasury no longer burns. It funds a commission, and the commission
-- pays out as the work is actually done.
CREATE TABLE IF NOT EXISTS commissions (
  id           TEXT PRIMARY KEY,
  place_id     TEXT NOT NULL,
  target_level INTEGER NOT NULL,
  -- What is left in the fund. Anything unspent goes back to the treasury.
  fund         REAL NOT NULL,
  -- Shifts of labour the work needs, and how many have been put in.
  labour_need  INTEGER NOT NULL,
  labour_done  INTEGER NOT NULL DEFAULT 0,
  -- Materials still to be bought, as JSON {good: qty}.
  materials    TEXT NOT NULL DEFAULT '{}',
  wage         REAL NOT NULL,
  opened_tick  INTEGER NOT NULL,
  closed_tick  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_commission_open ON commissions(place_id, closed_tick);

CREATE TABLE IF NOT EXISTS routes (
  from_id TEXT NOT NULL,
  to_id   TEXT NOT NULL,
  phases  INTEGER NOT NULL,
  PRIMARY KEY (from_id, to_id)
);

CREATE TABLE IF NOT EXISTS houses (
  id      TEXT PRIMARY KEY,
  name    TEXT NOT NULL,
  head_id TEXT,
  coin    REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS characters (
  id                 TEXT PRIMARY KEY,
  -- The nick. This is the only name anyone in the world ever sees.
  name               TEXT NOT NULL,
  account_id         TEXT,
  -- WHO DECIDES: native | human | external. Always publicly visible.
  mind               TEXT NOT NULL,
  tier               INTEGER NOT NULL,
  -- Initial disposition, never a class or a profession. 'own' means the mind
  -- brought its own psychology and the world does not model it. See ADR-0011.
  nature             TEXT NOT NULL DEFAULT 'pragmatic',
  -- How strongly this person registers what happens to them. Expected to drift.
  sensitivities      TEXT NOT NULL DEFAULT '{}',
  gender             TEXT NOT NULL DEFAULT 'x',
  attracted_to       TEXT NOT NULL DEFAULT '[]',
  house_id           TEXT,
  age                INTEGER NOT NULL,
  alive              INTEGER NOT NULL DEFAULT 1,
  place_id           TEXT NOT NULL,
  coin               REAL NOT NULL DEFAULT 0,
  office             TEXT NOT NULL DEFAULT 'none',
  motivation         TEXT NOT NULL,
  needs              TEXT NOT NULL,
  risk_aversion      REAL NOT NULL DEFAULT 0.5,
  busy_until_tick    INTEGER NOT NULL DEFAULT 0,
  busy_with          TEXT,
  intent_quota       INTEGER NOT NULL DEFAULT 12,
  standing           REAL NOT NULL DEFAULT 0.5,
  visual_identity_id TEXT,
  controller_token   TEXT,
  steward_mode       INTEGER NOT NULL DEFAULT 0,
  -- Days of food in them. Falls by one each morning and eating puts days back.
  -- Below -5 they turn desperate; below -7 it kills them.
  food_days          REAL NOT NULL DEFAULT 5,
  -- Built by work, worn down by idleness and hunger, capped by age. The one
  -- part of a person's strength they earn for themselves.
  condition          REAL NOT NULL DEFAULT 0.5,
  -- Age is carried as a real number so a lifetime can pass in fractions of a
  -- day without anybody's birthday being lost to rounding.
  age_years          REAL NOT NULL DEFAULT 30,
  -- Written once, never cleared. The dead stay in the world as a record.
  died_tick          INTEGER,
  death_cause        TEXT
);
CREATE INDEX IF NOT EXISTS idx_char_place ON characters(place_id);
CREATE INDEX IF NOT EXISTS idx_char_token ON characters(controller_token);

CREATE TABLE IF NOT EXISTS inventory (
  owner_id TEXT NOT NULL,
  good     TEXT NOT NULL,
  qty      REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_id, good)
);

-- How many units of a good this owner personally gathered or made. A gift of
-- flowers you picked yourself carries more weight than one you bought.
CREATE TABLE IF NOT EXISTS self_made (
  owner_id TEXT NOT NULL,
  good     TEXT NOT NULL,
  qty      REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_id, good)
);

CREATE TABLE IF NOT EXISTS prices (
  place_id         TEXT NOT NULL,
  good             TEXT NOT NULL,
  price            REAL NOT NULL,
  -- What this good is "normally" worth here. Prices are held to a band around
  -- it so a shortage produces an argument, not hyperinflation. See ADR-0008.
  reference        REAL NOT NULL DEFAULT 1,
  last_change_tick INTEGER NOT NULL DEFAULT -99,
  PRIMARY KEY (place_id, good)
);

CREATE TABLE IF NOT EXISTS propositions (
  id      TEXT PRIMARY KEY,
  kind    TEXT NOT NULL,
  subject TEXT NOT NULL,
  object  TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_prop_uniq
  ON propositions(kind, subject, IFNULL(object,''));

-- WORLD TRUTH. No agent ever reads this table.
CREATE TABLE IF NOT EXISTS truth (
  proposition_id TEXT PRIMARY KEY,
  value          REAL NOT NULL,
  updated_tick   INTEGER NOT NULL
);

-- AGENT BELIEF. This is what an agent gets instead of the truth.
CREATE TABLE IF NOT EXISTS beliefs (
  character_id        TEXT NOT NULL,
  proposition_id      TEXT NOT NULL,
  value               REAL NOT NULL,
  error               REAL NOT NULL DEFAULT 0,
  confidence          REAL NOT NULL DEFAULT 0.5,
  source              TEXT NOT NULL,
  source_character_id TEXT,
  -- Mouths between this belief and whoever actually saw the thing. 0 means
  -- "I was there". Certainty has to decay against something.
  hops                INTEGER NOT NULL DEFAULT 0,
  updated_tick        INTEGER NOT NULL,
  PRIMARY KEY (character_id, proposition_id)
);

-- SOMEBODY'S ASSERTION, which is neither a fact nor a belief (ADR-0016, I-3).
CREATE TABLE IF NOT EXISTS claims (
  id             TEXT PRIMARY KEY,
  proposition_id TEXT NOT NULL,
  value          REAL NOT NULL,
  asserted_by    TEXT NOT NULL,
  -- Who the speaker had it from; NULL when they saw it themselves.
  heard_from     TEXT,
  -- How sure the speaker was AS THEY SAID IT. "Josef says X" and "Josef
  -- reckons X, maybe" are different statements.
  confidence     REAL NOT NULL DEFAULT 0.5,
  deceptive      INTEGER NOT NULL DEFAULT 0,
  hops           INTEGER NOT NULL DEFAULT 0,
  created_tick   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS memories (
  id           TEXT PRIMARY KEY,
  character_id TEXT NOT NULL,
  kind         TEXT NOT NULL,
  subject_ids  TEXT NOT NULL,
  text_key     TEXT NOT NULL,
  text_params  TEXT NOT NULL DEFAULT '{}',
  salience     REAL NOT NULL,
  emotion      REAL NOT NULL DEFAULT 0,
  certainty    REAL NOT NULL DEFAULT 1,
  source       TEXT NOT NULL,
  event_id     TEXT,
  created_tick INTEGER NOT NULL,
  faded        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_mem_char ON memories(character_id, salience DESC);

-- Subjective feeling, asymmetric. A's view of B is a different row from B's view of A.
CREATE TABLE IF NOT EXISTS relationships (
  from_id               TEXT NOT NULL,
  to_id                 TEXT NOT NULL,
  dims                  TEXT NOT NULL,
  last_cause            TEXT NOT NULL DEFAULT '{}',
  digest                TEXT NOT NULL DEFAULT '',
  interactions          INTEGER NOT NULL DEFAULT 0,
  last_interaction_tick INTEGER NOT NULL DEFAULT -1,
  updated_tick          INTEGER NOT NULL,
  PRIMARY KEY (from_id, to_id)
);
CREATE INDEX IF NOT EXISTS idx_rel_to ON relationships(to_id);

-- Objective social fact, owned by the world. Same for every observer.
-- What the world knows happened, written whether or not a soul noticed. The
-- trace is certain; whether anybody ever links it to the person who left it is
-- a separate question entirely, and that is the whole design.
CREATE TABLE IF NOT EXISTS crimes (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL,
  culprit_id  TEXT NOT NULL,
  victim_id   TEXT,
  place_id    TEXT,
  good        TEXT NOT NULL,
  qty         REAL NOT NULL DEFAULT 0,
  value       REAL NOT NULL DEFAULT 0,
  tick        INTEGER NOT NULL,
  evidence    REAL NOT NULL DEFAULT 0,
  solved_tick INTEGER
);
CREATE INDEX IF NOT EXISTS idx_crime_culprit ON crimes(culprit_id, solved_tick);

-- And what individual people believe about it, which is a different thing and
-- may be wrong. A hiring or a loan is decided on this table, not on the one
-- above.
CREATE TABLE IF NOT EXISTS suspicions (
  holder_id  TEXT NOT NULL,
  suspect_id TEXT NOT NULL,
  crime_id   TEXT NOT NULL,
  weight     REAL NOT NULL DEFAULT 0,
  since      INTEGER NOT NULL,
  PRIMARY KEY (holder_id, crime_id)
);
CREATE INDEX IF NOT EXISTS idx_suspect ON suspicions(suspect_id);

CREATE TABLE IF NOT EXISTS bonds (
  id               TEXT PRIMARY KEY,
  kind             TEXT NOT NULL,
  a_id             TEXT NOT NULL,
  b_id             TEXT NOT NULL,
  strength         REAL NOT NULL DEFAULT 0.5,
  since            INTEGER NOT NULL,
  until            INTEGER,
  public_knowledge INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_bond_a ON bonds(a_id, until);
CREATE INDEX IF NOT EXISTS idx_bond_b ON bonds(b_id, until);

CREATE TABLE IF NOT EXISTS goals (
  id           TEXT PRIMARY KEY,
  character_id TEXT NOT NULL,
  motivation   TEXT NOT NULL,
  kind         TEXT NOT NULL,
  target_id    TEXT,
  urgency      REAL NOT NULL,
  secrecy      REAL NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'active',
  created_tick INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_goal_char ON goals(character_id, status);

-- Who works for whom, and on what terms. A building without people produces
-- nothing, so this table is what turns owning a mill into running one.
-- Open employment is the row with a null until; ended arrangements are kept, because a
-- village remembers who used to work for whom. See src/world/employment.ts.
CREATE TABLE IF NOT EXISTS employment (
  id          TEXT PRIMARY KEY,
  employer_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  place_id    TEXT NOT NULL,
  wage        REAL NOT NULL DEFAULT 0,
  since       INTEGER NOT NULL,
  until       INTEGER,
  unpaid_days INTEGER NOT NULL DEFAULT 0,
  -- What has quietly gone missing. World truth: the employer never sees it.
  skimmed     REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_emp_employer ON employment(employer_id, until);
CREATE INDEX IF NOT EXISTS idx_emp_employee ON employment(employee_id, until);
CREATE INDEX IF NOT EXISTS idx_emp_place ON employment(place_id, until);

CREATE TABLE IF NOT EXISTS contracts (
  id                  TEXT PRIMARY KEY,
  kind                TEXT NOT NULL,
  creditor_id         TEXT NOT NULL,
  debtor_id           TEXT NOT NULL,
  principal           REAL NOT NULL,
  due_tick            INTEGER NOT NULL,
  collateral_place_id TEXT,
  status              TEXT NOT NULL DEFAULT 'active'
);

-- Append-only. History is never rewritten.
CREATE TABLE IF NOT EXISTS events (
  id          TEXT PRIMARY KEY,
  tick        INTEGER NOT NULL,
  type        TEXT NOT NULL,
  place_id    TEXT,
  actor_id    TEXT,
  target_id   TEXT,
  payload     TEXT NOT NULL DEFAULT '{}',
  visibility  TEXT NOT NULL,
  salience    REAL NOT NULL DEFAULT 0,
  process     INTEGER NOT NULL DEFAULT 0,
  text_key    TEXT NOT NULL DEFAULT '',
  text_params TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_ev_tick ON events(tick);
CREATE INDEX IF NOT EXISTS idx_ev_place ON events(place_id, tick);
CREATE INDEX IF NOT EXISTS idx_ev_sal ON events(salience DESC);

-- Causal graph, written when the act commits. Never inferred afterwards.
CREATE TABLE IF NOT EXISTS causal_edges (
  child_id  TEXT NOT NULL,
  parent_id TEXT NOT NULL,
  kind      TEXT NOT NULL,
  weight    REAL NOT NULL DEFAULT 1,
  PRIMARY KEY (child_id, parent_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_edge_child ON causal_edges(child_id);

-- Every intent, including refused ones. A refusal is data too: the agent acted
-- on a belief that did not match the world.
CREATE TABLE IF NOT EXISTS intents (
  id            TEXT PRIMARY KEY,
  tick          INTEGER NOT NULL,
  actor_id      TEXT NOT NULL,
  type          TEXT NOT NULL,
  params        TEXT NOT NULL DEFAULT '{}',
  justification TEXT NOT NULL DEFAULT '{}',
  accepted      INTEGER NOT NULL,
  reject_reason TEXT,
  event_id      TEXT
);
CREATE INDEX IF NOT EXISTS idx_intent_tick ON intents(tick);
CREATE INDEX IF NOT EXISTS idx_intent_actor ON intents(actor_id);

CREATE TABLE IF NOT EXISTS chronicle (
  id        TEXT PRIMARY KEY,
  day       INTEGER NOT NULL,
  scope     TEXT NOT NULL,
  text_key  TEXT NOT NULL DEFAULT '',
  body      TEXT NOT NULL DEFAULT '',
  event_ids TEXT NOT NULL DEFAULT '[]',
  artwork   TEXT
);

CREATE TABLE IF NOT EXISTS visual_identities (
  id                 TEXT PRIMARY KEY,
  character_id       TEXT NOT NULL,
  revision           INTEGER NOT NULL,
  seed               INTEGER NOT NULL,
  prompt             TEXT NOT NULL,
  negative_prompt    TEXT NOT NULL DEFAULT '',
  age_band           TEXT NOT NULL,
  permanent_features TEXT NOT NULL DEFAULT '[]',
  clothing_style     TEXT NOT NULL DEFAULT '',
  anchor_images      TEXT NOT NULL DEFAULT '[]',
  embedding          TEXT,
  workflow_version   TEXT NOT NULL DEFAULT 'v0',
  status             TEXT NOT NULL DEFAULT 'pending',
  created_tick       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vis_char ON visual_identities(character_id, revision DESC);

-- The world only ever writes to this queue. It never waits on it.
CREATE TABLE IF NOT EXISTS render_queue (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL,
  subject_id   TEXT NOT NULL,
  priority     INTEGER NOT NULL DEFAULT 2,
  payload      TEXT NOT NULL DEFAULT '{}',
  status       TEXT NOT NULL DEFAULT 'queued',
  created_tick INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id           TEXT PRIMARY KEY,
  from_id      TEXT NOT NULL,
  to_id        TEXT NOT NULL,
  text         TEXT NOT NULL,
  register     TEXT NOT NULL DEFAULT 'plain',
  claim_id     TEXT,
  sent_tick    INTEGER NOT NULL,
  deliver_tick INTEGER NOT NULL,
  delivered    INTEGER NOT NULL DEFAULT 0,
  spoken       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_msg_to ON messages(to_id, delivered);
`;

/**
 * Accounts live in their OWN file, deliberately.
 *
 * They are not world state (ADR-0009), and keeping them in the world database
 * meant that reseeding a village silently destroyed everyone's login. A world
 * is disposable; an account is not. Wiping `world.sqlite` must never log
 * anybody out.
 */
const ACCOUNTS_SCHEMA = `
CREATE TABLE IF NOT EXISTS accounts (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  locale        TEXT NOT NULL DEFAULT 'en',
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sess_acct ON sessions(account_id);
`;

export function openAccountsDb(path = 'data/accounts.sqlite'): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(ACCOUNTS_SCHEMA);
  return db;
}

/**
 * COLUMNS ADDED AFTER A WORLD WAS ALREADY RUNNING.
 *
 * `CREATE TABLE IF NOT EXISTS` does exactly what it says: on a database that
 * already has the table it does NOTHING, including nothing about a column added
 * to the schema afterwards. So every field added while a world was live -
 * hectares, the standing crop, food reserve, condition, the death record - was
 * present in a fresh world and absent from the one somebody was actually
 * playing. A player on day nine was starving in front of a bakery because his
 * world had no well: not because the well failed, but because his database had
 * never heard of one.
 *
 * A world you have to destroy in order to update is not persistent. So: every
 * column that was ever added goes in this list with its definition, and it is
 * applied to whatever is there. Adding a column to SCHEMA without adding it
 * here means it will exist for you and not for anybody who was already living.
 *
 * Only ever ADD. Never drop, never rename, never change a type - a migration
 * that can lose data is a migration somebody will run on the wrong file.
 */
const ADDED_COLUMNS: [table: string, column: string, definition: string][] = [
  ['places', 'region', "TEXT NOT NULL DEFAULT 'village'"],
  ['places', 'level', 'INTEGER NOT NULL DEFAULT 1'],
  ['places', 'hectares', 'REAL NOT NULL DEFAULT 0'],
  ['places', 'yield_pool', 'REAL NOT NULL DEFAULT 0'],
  ['places', 'yield_regen', 'REAL NOT NULL DEFAULT 0'],
  ['places', 'yield_cap', 'REAL NOT NULL DEFAULT 0'],
  ['characters', 'food_days', 'REAL NOT NULL DEFAULT 5'],
  ['characters', 'condition', 'REAL NOT NULL DEFAULT 0.5'],
  ['characters', 'age_years', 'REAL NOT NULL DEFAULT 30'],
  ['characters', 'died_tick', 'INTEGER'],
  ['characters', 'death_cause', 'TEXT'],
  ['characters', 'visual_identity_id', 'TEXT'],
  ['world', 'treasury', 'REAL NOT NULL DEFAULT 0'],
  ['world', 'last_levy_tick', 'INTEGER NOT NULL DEFAULT 0'],
  ['employment', 'unpaid_days', 'INTEGER NOT NULL DEFAULT 0'],
  ['employment', 'skimmed', 'REAL NOT NULL DEFAULT 0'],
  // How far this belief is from the person who actually saw the thing. Without
  // it a rumour at the fourth remove is indistinguishable from an eyewitness,
  // and certainty has nothing to decay against. 0 means "I was there".
  ['beliefs', 'hops', 'INTEGER NOT NULL DEFAULT 0'],
  // How sure the speaker was AS THEY SAID IT. A claim without this is only
  // half a claim: "Josef says Vaclav is unfaithful" and "Josef reckons Vaclav
  // might be" are different statements and the hearer should not take them
  // the same way.
  ['claims', 'confidence', 'REAL NOT NULL DEFAULT 0.5'],
  // Who the speaker had it from, NULL when they saw it themselves. This is the
  // provenance chain: the thing that lets a village trace a story back.
  ['claims', 'heard_from', 'TEXT'],
];

function migrateColumns(db: DB): void {
  for (const [table, column, definition] of ADDED_COLUMNS) {
    let present: { name: string }[] = [];
    try {
      present = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[];
    } catch {
      continue; // the table itself does not exist here, which is not our business
    }
    if (present.length === 0) continue;
    if (present.some((c) => c.name === column)) continue;
    try {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    } catch {
      // A column that cannot be added is worth knowing about but is never worth
      // refusing to open the world over.
    }
  }
}

export function openDb(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  migrateColumns(db);
  return db;
}

// --- small helpers so the engine is not all boilerplate --------------------

export function one<T>(db: DB, sql: string, ...params: unknown[]): T | null {
  const r = db.prepare(sql).get(...(params as never[]));
  return (r ?? null) as T | null;
}

export function all<T>(db: DB, sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...(params as never[])) as T[];
}

export function run(db: DB, sql: string, ...params: unknown[]): void {
  db.prepare(sql).run(...(params as never[]));
}

export function j(v: unknown): string {
  return JSON.stringify(v);
}

export function pj<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
