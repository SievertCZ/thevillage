// WORLD ENGINE - the single authority on what is true.
//
// Nothing outside the process is called during a tick. Language models and
// image generation run elsewhere and their output enters the NEXT tick as
// queued intents. That keeps a tick a pure function
//   (state, seed, intents) -> (state, events)
// and therefore replayable, which is the only thing that makes a world full of
// autonomous agents debuggable.

import type { DB } from '../core/db.ts';
import { all, j, one, pj, run } from '../core/db.ts';
import type {
  ActionIntent,
  CausalEdgeKind,
  Character,
  Contract,
  FacilityKind,
  Gender,
  Good,
  ID,
  Justification,
  Motivation,
  Need,
  Phase,
  Place,
  PropositionKind,
  Register,
  Visibility,
  WorldEvent,
  WorldTime,
} from '../core/types.ts';
import { DAYS_PER_YEAR, FOUNDING_YEAR_AD, PHASES } from '../core/types.ts';
import { ensureShockTables } from './shocks.ts';
import { clamp, clamp01, makeIdGen, makeRng, type Rng } from '../core/util.ts';
import {
  activeBrawlAt, answered, brawlOf, callToAnswer, combatCapacity, drank,
  ensureCombatTables, enlist, exchange, injuryWorkPenalty, intoTheBrawl,
  leaveTheBrawl, settleIfDone, sideOf, woundSomebody, type Brawl,
} from './combat.ts';
import { castBallot } from './elections.ts';
import { NEUTRAL, bondInertiaFrom, sensitivityScale, type Sensitivities } from '../core/nature.ts';
import { reactionTo } from './reactions.ts';
import {
  ate,
  deathOf,
  desperation,
  die,
  resolveFight,
  starvationOf,
  workedAShift,
  FOOD_VALUE,
  MAX_RESERVE,
  HUNGRY_ENOUGH,
  canEat,
} from './survival.ts';
import { heardThat, sawThat, socialKnowledge, whatTheyThink } from '../agent/beliefs.ts';
import {
  LEVY_COOLDOWN,
  MAX_LEVEL,
  addToTreasury,
  improvementCost,
  lastLevyTick,
  levy,
  levyBite,
  markLevy,
  materialsOf,
  inputMultiplier,
  outputMultiplier,
  raiseLevel,
  treasury,
} from './estate.ts';
import {
  MAINTENANCE_COIN,
  WORKING_AGE,
  acknowledge,
  conceive,
  householdOf,
  conceptionChance,
  couldConceive,
  openSupport,
  openSupportsOf,
  recordMaintenance,
  recordSettlement,
  settlementFor,
  standingCostOf,
} from './birth.ts';
import { REFERENCE_PRICE, amountDue, customaryWage, tipsFor } from './wages.ts';
import {
  convictions,
  evidenceLeft,
  markSolved,
  notoriety,
  penaltyFor,
  proofStrength,
  recordTheft,
  strongestCaseAgainst,
  suspect as suspectOf,
  disreputeOf,
} from './crime.ts';
import { herdAt, slaughter as slaughterBeast, tended, tendingCost } from './livestock.ts';
import {
  commonStore,
  deposit as depositInGranary,
  heldAt,
  outOfCommonStore,
  pilfer,
  withdraw as withdrawFromGranary,
} from './granary.ts';
import { gatherableFor, recipeFor } from '../content/store.ts';
import { validateShape } from './grammar.ts';
import {
  createEmployment,
  effortMultiplier,
  employmentOf,
  endEmployment,
  isEmployedAt,
  loyalty,
  recordSkim,
  settleWages,
  skimChance,
  staffAt,
  staffOf,
  willAcceptOffer,
} from './employment.ts';
import {
  ADULT_AGE,
  applyFeeling,
  attemptRung,
  bondBetween,
  impressionKey,
  checkProgression,
  createBond,
  feelingDelta,
  getRelationship,
  kinOf,
  learnedIllOf,
  romanticallyCompatible,
  type Stimulus,
} from './relationships.ts';
import { outputMultiplierFor, skillAt, tradeOf, workedAt } from './skill.ts';

type CharRow = {
  id: string;
  name: string;
  account_id: string | null;
  mind: string;
  tier: number;
  nature: string;
  sensitivities: string;
  gender: string;
  attracted_to: string;
  house_id: string | null;
  age: number;
  age_years: number;
  condition: number;
  died_tick: number | null;
  death_cause: string | null;
  alive: number;
  place_id: string;
  coin: number;
  office: string;
  motivation: string;
  needs: string;
  risk_aversion: number;
  busy_until_tick: number;
  busy_with: string | null;
  intent_quota: number;
  standing: number;
  visual_identity_id: string | null;
  controller_token: string | null;
  steward_mode: number;
};

export type ExecResult =
  | { ok: true; eventId: ID; textKey: string; textParams: Record<string, string | number> }
  | { ok: false; code: string; reason: string };

export class World {
  db: DB;
  rng: Rng;
  private counters = new Map<string, () => string>();

  constructor(db: DB) {
    // The sky exists from the first request, not from the first dawn: /api/news read
    // `sky` on a fresh world before the shock layer had run once and answered 500.
    ensureShockTables(db);
    this.db = db;
    const w = one<{ rng_state: number }>(db, 'SELECT rng_state FROM world WHERE id = 1');
    this.rng = makeRng(w ? w.rng_state : 1);
    // Perception reads injuries and standing brawls on every look, so the
    // combat tables must exist the moment a World does - a fresh test world
    // that never ticked once crashed observe() without this.
    ensureCombatTables(db);
  }

  /** Deterministic ids: derived from a counter, never from clock or entropy. */
  nextId(prefix: string): string {
    let gen = this.counters.get(prefix);
    if (!gen) {
      const table = PREFIX_TABLE[prefix];
      let startAt = 0;
      if (table) {
        const c = one<{ n: number }>(this.db, `SELECT COUNT(*) AS n FROM ${table}`);
        startAt = c ? c.n : 0;
      }
      gen = makeIdGen(prefix);
      for (let i = 0; i < startAt; i++) gen();
      this.counters.set(prefix, gen);
    }
    // COUNT(*) is not a high-water mark. Delete a row - or reseed a world -
    // and the counter hands back an id that is already taken; `intents.id`
    // duly blew up a live tick and took the process with it. Walk past
    // anything the table already holds rather than trusting the count.
    const tbl = PREFIX_TABLE[prefix];
    let id = gen();
    if (tbl) {
      let guard = 0;
      while (one<{ n: number }>(this.db, `SELECT COUNT(*) AS n FROM ${tbl} WHERE id = ?`, id)?.n && guard++ < 10000) {
        id = gen();
      }
    }
    return id;
  }

  // --- time ----------------------------------------------------------------

  get tick(): number {
    const w = one<{ tick: number }>(this.db, 'SELECT tick FROM world WHERE id = 1');
    return w ? w.tick : 0;
  }

  time(tick = this.tick): WorldTime {
    // The single place a tick becomes a date. Fifteen call sites used to
    // recompute the day by hand and one computed the year; the year is what
    // the player asked to see, and it is built here or nowhere.
    const day = Math.floor(tick / PHASES.length) + 1;
    return {
      tick,
      day,
      dayOfYear: ((day - 1) % DAYS_PER_YEAR) + 1,
      year: FOUNDING_YEAR_AD + Math.floor((day - 1) / DAYS_PER_YEAR),
      phase: PHASES[tick % PHASES.length] as Phase,
    };
  }

  advanceTick(): void {
    run(this.db, 'UPDATE world SET tick = tick + 1, rng_state = ? WHERE id = 1', this.rng.state());
  }

  // --- characters ----------------------------------------------------------

  character(id: ID): Character | null {
    const r = one<CharRow>(this.db, 'SELECT * FROM characters WHERE id = ?', id);
    return r ? mapChar(r) : null;
  }

  charactersAt(placeId: ID): Character[] {
    return all<CharRow>(
      this.db,
      'SELECT * FROM characters WHERE place_id = ? AND alive = 1 ORDER BY id',
      placeId,
    ).map(mapChar);
  }

  /** Everyone the world has ever held, the dead included. */
  allCharacters(): Character[] {
    return all<CharRow>(this.db, 'SELECT * FROM characters ORDER BY alive DESC, id').map(mapChar);
  }

  livingCharacters(): Character[] {
    return all<CharRow>(this.db, 'SELECT * FROM characters WHERE alive = 1 ORDER BY id').map(mapChar);
  }

  characterByToken(token: string): Character | null {
    // A dead character used to answer to their token and go on walking about.
    const r = one<CharRow>(
      this.db, 'SELECT * FROM characters WHERE controller_token = ? AND alive = 1', token,
    );
    return r ? mapChar(r) : null;
  }

  /** Step the clock forward without simulating, for when a tick has failed. */
  setTick(n: number): void {
    run(this.db, 'UPDATE world SET tick = ? WHERE id = 1', n);
  }

  saveNeeds(id: ID, needs: Record<Need, number>): void {
    run(this.db, 'UPDATE characters SET needs = ? WHERE id = ?', j(needs), id);
  }

  setBusy(id: ID, untilTick: number, what: string | null): void {
    run(this.db, 'UPDATE characters SET busy_until_tick = ?, busy_with = ? WHERE id = ?', untilTick, what, id);
  }

  moveCharacter(id: ID, placeId: ID): void {
    run(this.db, 'UPDATE characters SET place_id = ? WHERE id = ?', placeId, id);
  }

  addCoin(id: ID, delta: number): void {
    run(this.db, 'UPDATE characters SET coin = MAX(0, coin + ?) WHERE id = ?', delta, id);
  }

  addStanding(id: ID, delta: number): void {
    run(this.db, 'UPDATE characters SET standing = MAX(0, MIN(1, standing + ?)) WHERE id = ?', delta, id);
  }

  // --- places --------------------------------------------------------------

  place(id: ID): Place | null {
    const r = one<{
      id: string;
      name: string;
      kind: string;
      region: string;
      owner_id: string | null;
      toll: number;
      work_slots: number;
      hectares: number;
      yield_pool: number;
      yield_regen: number;
      yield_cap: number;
      level: number;
    }>(this.db, 'SELECT * FROM places WHERE id = ?', id);
    if (!r) return null;
    return {
      id: r.id,
      name: r.name,
      kind: r.kind as Place['kind'],
      region: r.region,
      ownerId: r.owner_id,
      toll: r.toll,
      workSlots: r.work_slots,
      hectares: r.hectares,
      yieldPool: r.yield_pool,
      yieldRegen: r.yield_regen,
      yieldCap: r.yield_cap,
      level: Math.max(1, r.level ?? 1),
    };
  }

  places(): Place[] {
    return all<{ id: string }>(this.db, 'SELECT id FROM places ORDER BY id')
      .map((r) => this.place(r.id))
      .filter((p): p is Place => p !== null);
  }

  exits(placeId: ID): { placeId: ID; name: string; phases: number }[] {
    return all<{ to_id: string; phases: number; name: string }>(
      this.db,
      `SELECT r.to_id, r.phases, p.name FROM routes r
        JOIN places p ON p.id = r.to_id WHERE r.from_id = ? ORDER BY p.name`,
      placeId,
    ).map((r) => ({ placeId: r.to_id, name: r.name, phases: r.phases }));
  }

  /**
   * First step on the shortest path from A to B. Characters need to be able to
   * cross the village to reach someone, not just stumble into adjacent rooms.
   */
  nextHopToward(from: ID, to: ID): { placeId: ID; hops: number } | null {
    if (from === to) return null;
    const seen = new Set<string>([from]);
    let frontier: { at: ID; first: ID; hops: number }[] = this.exits(from).map((e) => ({
      at: e.placeId,
      first: e.placeId,
      hops: 1,
    }));
    for (const f of frontier) seen.add(f.at);
    while (frontier.length > 0) {
      const next: { at: ID; first: ID; hops: number }[] = [];
      for (const f of frontier) {
        if (f.at === to) return { placeId: f.first, hops: f.hops };
        for (const e of this.exits(f.at)) {
          if (seen.has(e.placeId)) continue;
          seen.add(e.placeId);
          next.push({ at: e.placeId, first: f.first, hops: f.hops + 1 });
        }
      }
      frontier = next;
    }
    return null;
  }

  /**
   * The whole way from A to B, with what it costs. Characters should be able to
   * say "I am going to the market" and walk there, rather than being made to
   * click through every doorway on the route like a maze puzzle.
   */
  pathTo(from: ID, to: ID): { path: ID[]; phases: number } | null {
    if (from === to) return { path: [], phases: 0 };
    const seen = new Set<string>([from]);
    let frontier: { at: ID; path: ID[]; phases: number }[] = [{ at: from, path: [], phases: 0 }];
    while (frontier.length > 0) {
      const next: { at: ID; path: ID[]; phases: number }[] = [];
      for (const f of frontier) {
        for (const e of this.exits(f.at)) {
          if (seen.has(e.placeId)) continue;
          seen.add(e.placeId);
          // Only a leg that crosses between settlements costs anything.
          const here = this.place(f.at);
          const there = this.place(e.placeId);
          const crosses = here && there && here.region !== there.region;
          const legCost = crosses ? e.phases : 0;
          const step = { at: e.placeId, path: [...f.path, e.placeId], phases: f.phases + legCost };
          if (e.placeId === to) return { path: step.path, phases: step.phases };
          next.push(step);
        }
      }
      frontier = next;
    }
    return null;
  }

  routePhases(from: ID, to: ID): number | null {
    const r = one<{ phases: number }>(
      this.db,
      'SELECT phases FROM routes WHERE from_id = ? AND to_id = ?',
      from,
      to,
    );
    return r ? r.phases : null;
  }

  // --- goods ---------------------------------------------------------------

  stock(ownerId: ID, good: Good): number {
    const r = one<{ qty: number }>(
      this.db,
      'SELECT qty FROM inventory WHERE owner_id = ? AND good = ?',
      ownerId,
      good,
    );
    return r ? r.qty : 0;
  }

  inventory(ownerId: ID): Partial<Record<Good, number>> {
    const rows = all<{ good: string; qty: number }>(
      this.db,
      'SELECT good, qty FROM inventory WHERE owner_id = ? AND qty > 0',
      ownerId,
    );
    const out: Partial<Record<Good, number>> = {};
    for (const r of rows) out[r.good as Good] = r.qty;
    return out;
  }

  addStock(ownerId: ID, good: Good, delta: number): void {
    run(
      this.db,
      `INSERT INTO inventory (owner_id, good, qty) VALUES (?, ?, MAX(0, ?))
       ON CONFLICT(owner_id, good) DO UPDATE SET qty = MAX(0, qty + ?)`,
      ownerId,
      good,
      delta,
      delta,
    );
  }

  /** Units of this good the owner gathered or made themselves. */
  selfMade(ownerId: ID, good: Good): number {
    const r = one<{ qty: number }>(
      this.db,
      'SELECT qty FROM self_made WHERE owner_id = ? AND good = ?',
      ownerId,
      good,
    );
    return r ? r.qty : 0;
  }

  addSelfMade(ownerId: ID, good: Good, delta: number): void {
    run(
      this.db,
      `INSERT INTO self_made (owner_id, good, qty) VALUES (?, ?, MAX(0, ?))
       ON CONFLICT(owner_id, good) DO UPDATE SET qty = MAX(0, qty + ?)`,
      ownerId,
      good,
      delta,
      delta,
    );
  }

  price(placeId: ID, good: Good): number | null {
    const r = one<{ price: number }>(
      this.db,
      'SELECT price FROM prices WHERE place_id = ? AND good = ?',
      placeId,
      good,
    );
    return r ? r.price : null;
  }

  priceMeta(placeId: ID, good: Good): { price: number; reference: number; lastChangeTick: number } | null {
    const r = one<{ price: number; reference: number; last_change_tick: number }>(
      this.db,
      'SELECT price, reference, last_change_tick FROM prices WHERE place_id = ? AND good = ?',
      placeId,
      good,
    );
    return r ? { price: r.price, reference: r.reference, lastChangeTick: r.last_change_tick } : null;
  }

  /**
   * Prices are held inside a band around a reference. Scarcity should make
   * bread dear enough to argue about, not send it to a thousand coin - an
   * unbounded feedback loop is the most common way a simulation like this
   * eats itself. See ADR-0008.
   */
  setPrice(placeId: ID, good: Good, price: number, byActor = false): number {
    const meta = this.priceMeta(placeId, good);
    const reference = meta ? meta.reference : price;
    const bounded = Math.max(reference * 0.4, Math.min(reference * 3, price));
    const rounded = Math.round(bounded * 10) / 10;
    run(
      this.db,
      `INSERT INTO prices (place_id, good, price, reference, last_change_tick) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(place_id, good) DO UPDATE SET price = ?, last_change_tick = ?`,
      placeId,
      good,
      rounded,
      reference,
      byActor ? this.tick : -99,
      rounded,
      byActor ? this.tick : (meta ? meta.lastChangeTick : -99),
    );
    return rounded;
  }

  // --- truth ---------------------------------------------------------------

  propositionId(kind: PropositionKind, subject: ID, object: string | null): ID {
    const existing = one<{ id: string }>(
      this.db,
      "SELECT id FROM propositions WHERE kind = ? AND subject = ? AND IFNULL(object, '') = ?",
      kind,
      subject,
      object ?? '',
    );
    if (existing) return existing.id;
    const id = this.nextId('prop');
    run(
      this.db,
      'INSERT INTO propositions (id, kind, subject, object) VALUES (?, ?, ?, ?)',
      id,
      kind,
      subject,
      object,
    );
    return id;
  }

  setTruth(kind: PropositionKind, subject: ID, object: string | null, value: number): ID {
    const pid = this.propositionId(kind, subject, object);
    const t = this.tick;
    run(
      this.db,
      `INSERT INTO truth (proposition_id, value, updated_tick) VALUES (?, ?, ?)
       ON CONFLICT(proposition_id) DO UPDATE SET value = ?, updated_tick = ?`,
      pid,
      value,
      t,
      value,
      t,
    );
    return pid;
  }

  truth(pid: ID): number | null {
    const r = one<{ value: number }>(this.db, 'SELECT value FROM truth WHERE proposition_id = ?', pid);
    return r ? r.value : null;
  }

  // --- contracts -----------------------------------------------------------

  contract(id: ID): Contract | null {
    const r = one<{
      id: string;
      kind: string;
      creditor_id: string;
      debtor_id: string;
      principal: number;
      due_tick: number;
      collateral_place_id: string | null;
      status: string;
    }>(this.db, 'SELECT * FROM contracts WHERE id = ?', id);
    if (!r) return null;
    return {
      id: r.id,
      kind: r.kind as Contract['kind'],
      creditorId: r.creditor_id,
      debtorId: r.debtor_id,
      principal: r.principal,
      dueTick: r.due_tick,
      collateralPlaceId: r.collateral_place_id,
      status: r.status as Contract['status'],
    };
  }

  contractsOf(characterId: ID): Contract[] {
    return all<{ id: string }>(
      this.db,
      "SELECT id FROM contracts WHERE (creditor_id = ? OR debtor_id = ?) AND status = 'active' ORDER BY due_tick",
      characterId,
      characterId,
    )
      .map((r) => this.contract(r.id))
      .filter((c): c is Contract => c !== null);
  }

  // --- events and causality ------------------------------------------------

  emit(
    ev: {
      type: string;
      placeId?: ID | null;
      actorId?: ID | null;
      targetId?: ID | null;
      payload?: Record<string, unknown>;
      visibility?: Visibility;
      salience?: number;
      process?: boolean;
      textKey: string;
      textParams?: Record<string, string | number>;
    },
    causes: { parentId: ID; kind: CausalEdgeKind; weight?: number }[] = [],
  ): ID {
    const id = this.nextId('ev');
    run(
      this.db,
      `INSERT INTO events (id, tick, type, place_id, actor_id, target_id, payload, visibility, salience, process, text_key, text_params)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      this.tick,
      ev.type,
      ev.placeId ?? null,
      ev.actorId ?? null,
      ev.targetId ?? null,
      j(ev.payload ?? {}),
      ev.visibility ?? 'local',
      ev.salience ?? 0,
      ev.process ? 1 : 0,
      ev.textKey,
      j(ev.textParams ?? {}),
    );
    for (const c of causes) {
      if (!c.parentId) continue;
      run(
        this.db,
        'INSERT OR IGNORE INTO causal_edges (child_id, parent_id, kind, weight) VALUES (?, ?, ?, ?)',
        id,
        c.parentId,
        c.kind,
        c.weight ?? 1,
      );
    }
    return id;
  }

  event(id: ID): WorldEvent | null {
    const r = one<{
      id: string;
      tick: number;
      type: string;
      place_id: string | null;
      actor_id: string | null;
      target_id: string | null;
      payload: string;
      visibility: string;
      salience: number;
      process: number;
      text_key: string;
      text_params: string;
    }>(this.db, 'SELECT * FROM events WHERE id = ?', id);
    if (!r) return null;
    return {
      id: r.id,
      tick: r.tick,
      type: r.type,
      placeId: r.place_id,
      actorId: r.actor_id,
      targetId: r.target_id,
      payload: pj<Record<string, unknown>>(r.payload, {}),
      visibility: r.visibility as Visibility,
      salience: r.salience,
      process: r.process === 1,
      textKey: r.text_key,
      textParams: pj<Record<string, string | number>>(r.text_params, {}),
    };
  }

  /**
   * Walk the recorded causal graph upward. This only reads edges that were
   * written when acts committed - it never infers. When an edge is missing the
   * answer is "we do not know", not a plausible invented story.
   */
  /**
   * The causes behind an event, breadth-first. `via` is the event each cause
   * was reached THROUGH - the child on the edge - so a caller who must hide
   * one cause can drop what hangs from it and nothing else.
   */
  why(eventId: ID, maxDepth = 6): { event: WorldEvent; kind: string; depth: number; via: ID }[] {
    const out: { event: WorldEvent; kind: string; depth: number; via: ID }[] = [];
    const seen = new Set<string>([eventId]);
    let frontier = [{ id: eventId, depth: 0 }];
    while (frontier.length > 0) {
      const next: { id: ID; depth: number }[] = [];
      for (const f of frontier) {
        if (f.depth >= maxDepth) continue;
        const parents = all<{ parent_id: string; kind: string }>(
          this.db,
          'SELECT parent_id, kind FROM causal_edges WHERE child_id = ? ORDER BY weight DESC',
          f.id,
        );
        for (const p of parents) {
          if (seen.has(p.parent_id)) continue;
          seen.add(p.parent_id);
          const ev = this.event(p.parent_id);
          if (!ev) continue;
          out.push({ event: ev, kind: p.kind, depth: f.depth + 1, via: f.id });
          next.push({ id: p.parent_id, depth: f.depth + 1 });
        }
      }
      frontier = next;
    }
    return out;
  }

  recentEventsAt(placeId: ID, sinceTick: number): WorldEvent[] {
    return all<{ id: string }>(
      this.db,
      `SELECT id FROM events WHERE place_id = ? AND tick >= ? AND visibility != 'private'
       ORDER BY tick DESC, id DESC LIMIT 12`,
      placeId,
      sinceTick,
    )
      .map((r) => this.event(r.id))
      .filter((e): e is WorldEvent => e !== null);
  }

  // --- intents -------------------------------------------------------------

  recordIntent(intent: ActionIntent, accepted: boolean, rejectReason: string | null, eventId: ID | null): void {
    run(
      this.db,
      `INSERT INTO intents (id, tick, actor_id, type, params, justification, accepted, reject_reason, event_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      intent.id,
      intent.tick,
      intent.actorId,
      intent.type,
      j(intent.params),
      j(intent.justification),
      accepted ? 1 : 0,
      rejectReason,
      eventId,
    );
  }

  makeIntent(
    actorId: ID,
    type: string,
    params: Record<string, string | number>,
    justification: Justification,
  ): ActionIntent {
    return { id: this.nextId('int'), actorId, type, params, justification, tick: this.tick };
  }
}

const PREFIX_TABLE: Record<string, string> = {
  cr: 'crimes',
  ev: 'events',
  int: 'intents',
  prop: 'propositions',
  con: 'contracts',
  msg: 'messages',
  mem: 'memories',
  bond: 'bonds',
  pl: 'places',
  goal: 'goals',
  claim: 'claims',
  emp: 'employment',
  // A COMMISSION IS A ROW LIKE ANY OTHER, AND IT WAS THE ONE PREFIX MISSING
  // FROM THIS TABLE.
  //
  // Without a table to prime from, the counter for `com` started at nought on
  // every process start, so the first public works after a restart tried to
  // insert `com_00001` over a commission the parish had already ordered. That
  // threw UNIQUE, and the throw took the whole dawn phase with it - wages,
  // starvation, spoilage, relief and births all went undone that morning
  // because the bailiff wanted a better chapel.
  com: 'commissions',
};

function mapChar(r: CharRow): Character {
  return {
    id: r.id,
    name: r.name,
    mind: r.mind as Character['mind'],
    tier: r.tier as Character['tier'],
    accountId: r.account_id,
    nature: r.nature,
    sensitivities: pj<Record<string, number>>(r.sensitivities, {}),
    gender: r.gender as Gender,
    attractedTo: pj<Gender[]>(r.attracted_to, []),
    houseId: r.house_id,
    // The stored real-valued age is the truth; the integer column is a leftover.
    age: Math.floor(r.age_years ?? r.age),
    condition: r.condition ?? 0.5,
    // This was simply missing, and everything that read `c.foodDays` off the
    // object got `undefined` - birth outcomes treated every mother as starving
    // (`?? 0`), and the slaughter advice misread every owner's larder. The
    // column was always there; the object never carried it.
    foodDays: r.food_days ?? 0,
    diedTick: r.died_tick,
    deathCause: r.death_cause,
    alive: r.alive === 1,
    placeId: r.place_id,
    coin: r.coin,
    office: r.office as Character['office'],
    motivation: pj<Record<Motivation, number>>(r.motivation, {} as Record<Motivation, number>),
    needs: pj<Record<Need, number>>(r.needs, {} as Record<Need, number>),
    riskAversion: r.risk_aversion,
    busyUntilTick: r.busy_until_tick,
    busyWith: r.busy_with,
    intentQuota: r.intent_quota,
    standing: r.standing,
    visualIdentityId: r.visual_identity_id,
    controllerToken: r.controller_token,
    stewardMode: r.steward_mode === 1,
  };
}

/** Salience is computed, never assigned by a language model. */
export function computeSalience(actionWeight: number, actor: Character | null): number {
  const tierBoost = actor ? 1 + actor.tier * 0.18 : 1;
  const officeBoost = actor && actor.office !== 'none' ? 1.25 : 1;
  return clamp01(actionWeight * tierBoost * officeBoost);
}

// ---------------------------------------------------------------------------
// Execution. This is the only place world state ever changes.
// ---------------------------------------------------------------------------

/**
 * HOW OLD YOU HAVE TO BE, by verb. Two thresholds, and they mean different
 * things.
 *
 * TWELVE is a body: a pair of hands that can hold a scythe, carry a sack out
 * of somebody's store, water a herd or land a blow. It is `WORKING_AGE`, the
 * same number the household model already uses to decide who fills the larder
 * and who only eats from it, so a child who may not work is exactly a child who
 * is still kept.
 *
 * EIGHTEEN is a place in the parish. An office and a voice at the count are the
 * franchise, and the franchise is the one thing in this village that a person
 * has to come of age for. `ADULT_AGE` already says so for marriage.
 *
 * Everything absent from this table is open to anybody old enough to have an
 * intention at all: a child may walk, rest, eat, speak, gather flowers, buy
 * bread and be given things, which is a childhood rather than a statue.
 */
export const AGE_GATE: Record<string, number> = {
  work: WORKING_AGE,
  tend: WORKING_AGE,
  steal: WORKING_AGE,
  assault: WORKING_AGE,
  claim_office: ADULT_AGE,
  support: ADULT_AGE,
};

export function execute(world: World, intent: ActionIntent): ExecResult {
  const shape = validateShape({ actorId: intent.actorId, type: intent.type, params: intent.params });
  if (!shape.ok) return { ok: false, code: shape.code, reason: shape.reason };
  const def = shape.def;

  const actor = world.character(intent.actorId);
  if (!actor || !actor.alive) return { ok: false, code: 'no_actor', reason: 'No such living character.' };
  if (actor.busyUntilTick > world.tick && intent.type !== 'hasten') {
    // `hasten` is the one act that must pass this gate - it EXISTS to end the
    // busy state, and the gate was refusing it with "Něco děláš".
    return { ok: false, code: 'busy', reason: `${actor.name} is occupied until tick ${actor.busyUntilTick}.` };
  }

  // A CHILD IS NOT A SMALL ADULT.
  //
  // Nothing anywhere asked how old an actor was. `canWork` has said twelve
  // since the day it was written and had no caller, so a child of eight months
  // put in a shift on the North Field and was paid for it - and would have
  // stolen, thrown a punch, claimed an office and cast a ballot on the same
  // terms as anybody.
  //
  // It belongs here rather than in the affordance list because this is the
  // boundary (ADR-0007): it has to hold for a person in a child's body exactly
  // as it holds for a native mind, and an affordance is only a suggestion.
  const gate = AGE_GATE[intent.type];
  if (gate !== undefined && actor.age < gate) {
    return { ok: false, code: 'too_young', reason: `${actor.name} is too young for that.` };
  }

  if (def.requiresCoPresence) {
    // Every word the grammar uses for "the other person in this act". Missing
    // one means the act is refused as though that person did not exist, which
    // is a confusing way to say "you named them with a different preposition".
    const targetId = String(
      intent.params.to ?? intent.params.target ?? intent.params.who ?? intent.params.from ?? '',
    );
    const target = targetId ? world.character(targetId) : null;
    if (!target || !target.alive) return { ok: false, code: 'no_target', reason: 'No such character.' };
    if (target.placeId !== actor.placeId) {
      return { ok: false, code: 'not_present', reason: `${target.name} is not here.` };
    }
  }

  // Causal parents: the events behind the memories that motivated this act.
  const causes: { parentId: ID; kind: CausalEdgeKind; weight?: number }[] = [];
  for (const evId of (intent.justification.causeEventIds ?? []).slice(0, 3)) {
    causes.push({ parentId: evId, kind: 'triggered_by', weight: 0.9 });
  }
  for (const memId of intent.justification.memoryIds.slice(0, 3)) {
    const m = one<{ event_id: string | null }>(
      world.db,
      'SELECT event_id FROM memories WHERE id = ?',
      memId,
    );
    if (m && m.event_id) causes.push({ parentId: m.event_id, kind: 'motivated_by', weight: 0.8 });
  }

  const handler = HANDLERS[intent.type];
  if (!handler) return { ok: false, code: 'not_implemented', reason: `No handler for "${intent.type}".` };

  actInFlight = intent.type;
  const result = handler({
    world,
    actor,
    intent,
    salience: computeSalience(def.weight, actor),
    causes,
  });
  if (result.ok) {
    // Never shorten what the handler already decided. `move` charges the length
    // of the road it just walked; overwriting that with the verb's flat
    // duration made a half-day journey cost nothing and let a traveller bounce
    // straight back from the market town.
    const fresh = world.character(actor.id);
    const own = fresh ? fresh.busyUntilTick : 0;
    const byVerb = world.tick + def.duration;
    if (byVerb > own) world.setBusy(actor.id, byVerb, intent.type);
  }
  return result;
}

/**
 * Which act is currently being executed. The engine resolves one intent at a
 * time on one thread, so this is unambiguous, and it saves threading the action
 * type through every `react()` call site just so a reaction can name the deed.
 */
let actInFlight = '';

type HandlerCtx = {
  world: World;
  actor: Character;
  intent: ActionIntent;
  salience: number;
  causes: { parentId: ID; kind: CausalEdgeKind; weight?: number }[];
};

type Handler = (c: HandlerCtx) => ExecResult;

const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const ok = (
  eventId: ID,
  textKey: string,
  textParams: Record<string, string | number> = {},
): ExecResult => ({ ok: true, eventId, textKey, textParams });

/**
 * Record how an act felt to the person on the receiving end, and check whether
 * the relationship has earned a new rung on the intimacy ladder.
 */
function react(
  world: World,
  receiverId: ID,
  actorId: ID,
  stimulus: Stimulus,
  eventId: ID,
  memory?: { key: string; params: Record<string, string | number>; kind: string; emotion: number },
): void {
  const receiver = world.character(receiverId);
  if (!receiver) return;
  const rel = getRelationship(world.db, receiverId, actorId);
  const bond = bondBetween(world.db, receiverId, actorId);
  const beforeImpression = impressionKey(rel, bond ? bond.kind : null);
  const delta = feelingDelta(stimulus, receiver, rel);

  // Disposition points INWARD: it scales how strongly the RECEIVER registers
  // what just happened, never how appealing the actor is. A nature that made
  // everyone like you more would be a buff wearing a personality as a costume.
  // How others come to see you is decided by what you actually do.
  const sens = { ...NEUTRAL, ...receiver.sensitivities } as Sensitivities;
  for (const dim of Object.keys(delta) as (keyof typeof delta)[]) {
    const v = delta[dim];
    if (v === undefined) continue;
    delta[dim] = v * sensitivityScale(sens, String(dim), v);
  }
  // Someone who commits hard is also harder to shift once committed.
  const inertia = bond ? bond.strength * bondInertiaFrom(sens) * 2 : 0;
  applyFeeling(world.db, receiverId, actorId, delta, eventId, world.tick, Math.min(0.6, inertia));

  // The actor gets to know the other person too. Recording only the receiver's
  // side leaves the actor permanently unfamiliar with everyone they meet - and
  // an agent that never grows familiar never stops making small talk.
  applyFeeling(
    world.db,
    actorId,
    receiverId,
    { familiarity: 0.05, affection: (delta.affection ?? 0) * 0.25 },
    eventId,
    world.tick,
    bond ? bond.strength : 0,
  );

  if (memory) {
    const salience = clamp01(0.3 + Math.abs(memory.emotion) * 0.6);
    run(
      world.db,
      `INSERT INTO memories (id, character_id, kind, subject_ids, text_key, text_params, salience, emotion, certainty, source, event_id, created_tick, faded)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'witnessed', ?, ?, 0)`,
      world.nextId('mem'),
      receiverId,
      memory.kind,
      j([actorId]),
      memory.key,
      j(memory.params),
      salience,
      memory.emotion,
      eventId,
      world.tick,
    );
  }

  // Make it visible. An act that changes how somebody feels but leaves no sign
  // of it might as well not have happened, from where the player is standing.
  const actorNow = world.character(actorId);
  const receiverNow = world.character(receiverId);
  if (actorNow && receiverNow) {
    const after = getRelationship(world.db, receiverId, actorId);
    const afterBond = bondBetween(world.db, receiverId, actorId);
    const reaction = reactionTo({
      actor: actorNow,
      receiver: receiverNow,
      type: actInFlight,
      delta,
      after,
      beforeImpression,
      afterImpression: impressionKey(after, afterBond ? afterBond.kind : null),
    });
    if (reaction) {
      world.emit(
        {
          type: 'Reacted',
          placeId: receiverNow.placeId,
          actorId: receiverNow.id,
          targetId: actorNow.id,
          visibility: 'local',
          salience: Math.min(0.5, reaction.weight * 0.5),
          textKey: reaction.line.key,
          textParams: reaction.line.params,
          payload: {
            to: actorNow.id,
            shiftKey: reaction.shift ? reaction.shift.key : null,
            shiftParams: reaction.shift ? reaction.shift.params : null,
          },
        },
        [{ parentId: eventId, kind: 'triggered_by', weight: 1 }],
      );
    }
  }

  maybeAdvanceBond(world, receiverId, actorId, eventId);
}

/** Bond transitions are events with real causal parents, not dice rolls. */
function maybeAdvanceBond(world: World, aId: ID, bId: ID, triggerEventId: ID): void {
  const a = world.character(aId);
  const b = world.character(bId);
  if (!a || !b) return;
  if (kinOf(world.db, aId).includes(bId)) return;
  const prog = checkProgression(world.db, a, b, world.tick);
  if (!prog) return;

  const existing = bondBetween(world.db, aId, bId);
  if (existing) run(world.db, 'UPDATE bonds SET until = ? WHERE id = ?', world.tick, existing.id);
  createBond(world.db, world.nextId('bond'), prog.advance, a.id, b.id, world.tick, {
    strength: prog.advance === 'spouse' ? 0.9 : prog.advance === 'betrothed' ? 0.75 : 0.6,
    publicKnowledge: prog.advance !== 'lover',
  });

  const keyByBond: Record<string, string> = {
    companion: 'ev.befriended',
    lover: 'ev.becameLovers',
    betrothed: 'ev.betrothed',
    spouse: 'ev.married',
  };
  const causes = prog.causes.map((c) => ({ parentId: c, kind: 'motivated_by' as CausalEdgeKind, weight: 1 }));
  causes.push({ parentId: triggerEventId, kind: 'triggered_by', weight: 1 });
  world.emit(
    {
      type: `Bond:${prog.advance}`,
      placeId: a.placeId,
      actorId: a.id,
      targetId: b.id,
      visibility: prog.advance === 'lover' ? 'private' : 'public',
      salience: prog.advance === 'spouse' ? 0.95 : prog.advance === 'betrothed' ? 0.8 : 0.5,
      textKey: keyByBond[prog.advance] ?? 'ev.befriended',
      textParams: { actor: a.name, target: b.name },
    },
    causes,
  );
}


/**
 * A social fact enters the world, and whoever was standing there sees it.
 * Everybody else will only ever know it because somebody told them - which is
 * what makes "who works for whom" something that can be got wrong, repeated,
 * and used.
 */
function publish(
  world: World,
  // `unfaithful` was already being published here and was not in this union.
  // Nothing complained: the project runs `.ts` through Node's type stripping
  // and has no typecheck step, so this list is documentation, not a check.
  kind: 'works_for' | 'skimmed' | 'stole' | 'unfaithful',
  subject: ID,
  object: string | null,
  value: number,
  placeId: ID,
  exclude: ID[] = [],
  chance = 1,
): ID {
  const pid = world.setTruth(kind, subject, object, value);
  for (const w of world.charactersAt(placeId)) {
    if (exclude.includes(w.id)) continue;
    if (chance < 1 && !world.rng.chance(chance)) continue;
    sawThat(world, w.id, kind, subject, object, value);
  }
  return pid;
}

/**
 * How much of what you meant to take the ground will actually give. On land
 * that has been worked over already, the answer is less than you hoped, and on
 * land that has been worked over hard, almost nothing.
 *
 * This is where scarcity actually lives. Everything above it - price, hoarding,
 * theft, who eats and who does not - is downstream of a number that can run
 * out, and before this existed none of it could.
 */
function takeFromLand(world: World, place: Place, want: number, extracting: boolean): number {
  if (!extracting) return want;
  const got = Math.min(want, Math.max(0, place.yieldPool));
  if (got > 0) {
    run(world.db, 'UPDATE places SET yield_pool = MAX(0, yield_pool - ?) WHERE id = ?', got, place.id);
    place.yieldPool = Math.max(0, place.yieldPool - got);
  }
  return Math.round(got * 100) / 100;
}

/**
 * The least anybody would bother to swallow. Below this a holding is rounding
 * dust left by a toll or a morning's damp, not a meal.
 */
const CRUMB = 0.05;

/**
 * WHAT A PORTION PUTS BACK.
 *
 * `ate` stays the one writer of a food reserve and it books a WHOLE unit,
 * which is right for a loaf and wrong for the six tenths of one that a toll,
 * a wage in kind or a week of damp actually leaves in somebody's bag. A part
 * portion feeds a person in proportion, against the same cap, and nothing else
 * about eating changes.
 */
function mealOf(world: World, actor: Character, good: Good, portion: number): number {
  if (portion >= 1) return ate(world.db, actor.id, good, world.tick);
  const worth = (FOOD_VALUE[good] ?? 0) * portion;
  const before = actor.foodDays ?? 0;
  const after = Math.min(MAX_RESERVE, before + worth);
  run(world.db, 'UPDATE characters SET food_days = ? WHERE id = ?', after, actor.id);
  return Math.round((after - before) * 10) / 10;
}

/**
 * BEING FED, BY WHATEVER ROUTE.
 *
 * A person carries two hungers. `food_days` is the larder the body burns
 * through; `needs.hunger` is the one the mind acts on and speaks from. Only the
 * `eat` handler ever moved the second, so anybody fed any OTHER way ended up
 * with a full reserve and a starving mind - and went on saying so, because the
 * speech dossier reads `needs.hunger` while the client reads `food_days`.
 *
 * Observed: a woman handed three loaves answered every question about a wedding
 * by saying her stomach was louder than any talk of one. She was carrying the
 * bread while she said it.
 *
 * Both move here, together. A second way to be fed added later gets it right by
 * default instead of quietly reopening the gap.
 */
function nourish(world: World, who: Character, good: Good, portion: number): number {
  const needs = { ...who.needs };
  // A substantial meal against a thin one, read off what it is actually worth
  // rather than off a second list of names - and a part portion fills a person
  // only as far as it goes.
  needs.hunger = clamp01(
    (needs.hunger ?? 0) - ((FOOD_VALUE[good] ?? 1) >= 2 ? 0.6 : 0.35) * portion,
  );
  world.saveNeeds(who.id, needs);
  return mealOf(world, who, good, portion);
}


/**
 * WHO ELSE THIS TOUCHES.
 *
 * Most of the drama in a village is not between the two people involved. It is
 * in the third one who cared, found out, and had to decide what to do about
 * it. Anybody bound to either of them, or who feels strongly enough about
 * them, learns it - by seeing it, or later, from somebody who did.
 */
function thirdParties(world: World, a: Character, b: Character, eventId: ID, witnessed: boolean): void {
  const others = world.livingCharacters().filter((c) => c.id !== a.id && c.id !== b.id);
  for (const c of others) {
    for (const [subject, other] of [[a, b], [b, a]] as [Character, Character][]) {
      const rel = getRelationship(world.db, c.id, subject.id);
      const bond = bondBetween(world.db, c.id, subject.id);
      const invested = bond !== null || rel.dims.desire > 0.4 || rel.dims.affection > 0.55;
      if (!invested) continue;
      // You either saw it, or word reached you. Word does not always reach you.
      const here = c.placeId === a.placeId;
      if (!witnessed && !here && !world.rng.chance(0.3)) continue;

      applyFeeling(
        world.db,
        c.id,
        subject.id,
        { rivalry: bond ? 0.35 : 0.15, trust: bond ? -0.3 : -0.1, affection: bond ? -0.2 : -0.05 },
        eventId,
        world.tick,
        0,
      );
      // And the rival is not forgiven either, which is how feuds start.
      applyFeeling(world.db, c.id, other.id, { rivalry: 0.2, affection: -0.1 }, eventId, world.tick, 0);
      run(
        world.db,
        `INSERT INTO memories (id, character_id, kind, subject_ids, text_key, text_params, salience, emotion, certainty, source, event_id, created_tick, faded)
         VALUES (?, ?, 'TRAUMA', ?, 'mem.betrayedWith', ?, 0.85, -0.8, ?, ?, ?, ?, 0)`,
        world.nextId('mem'), c.id, j([subject.id, other.id]),
        j({ other: subject.name, third: other.name }),
        here || witnessed ? 1 : 0.6,
        here || witnessed ? 'witnessed' : 'told',
        eventId, world.tick,
      );
    }
  }
}

/**
 * ONE HANDLER FOR EVERY RUNG.
 *
 * flirt, court, kiss and intimacy differ by a single constant. Everything that
 * decides whether one of them happens lives in `attemptRung`, and the ladder
 * keeps no memory except the event log - so if this does not emit, the rung did
 * not happen, and there is nothing to desync.
 *
 * The world never depicts any of it. What comes back is a list of consequences,
 * and those are what this file acts on below.
 */
function rungHandler(rung: 'flirt' | 'court' | 'kiss' | 'intimacy'): Handler {
  return ({ world, actor, intent, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };

    const r = attemptRung(world.db, actor, to, rung, world.tick, {
      emit: (ev) => world.emit(ev, causes),
      // Everybody standing there. This is what decides jealousy and gossip -
      // and it is the difference between a private thing and a known one.
      witnesses: world.charactersAt(actor.placeId).map((c) => c.id),
      placeId: actor.placeId,
      rng: world.rng,
      consent: consentFor(world, actor, to),
    });

    const params = { actor: actor.name, target: to.name };
    if (r.outcome === 'blocked') {
      // The KEY as well as the reason: the engine has no locale and must not
      // pretend to. Handing the adapter a key it can render is the difference
      // between "That is not the next thing between them" and `bond.block.skipped`.
      return { ok: false, code: 'refused', reason: r.reasonKey ?? 'Not now.', reasonKey: r.reasonKey };
    }
    if (r.outcome === 'awaiting_consent') {
      // A mind that brought its own is ASKED. The world computes no number for
      // it, not even a hidden one, and waits for an answer through `respond`.
      askForConsent(world, actor, to, rung, r.awaitingFrom ?? to.id);
      return ok(r.eventId ?? '', 'ev.rung.asked', params);
    }
    if (r.outcome === 'refused') {
      // The dictionary's key is `ev.rung.refused` - the per-rung suffix pointed at
      // nothing and a player read the raw key as a sentence.
      //
      // AND THE NO HAS A MOUTH (Jan, 2026-08-29: "všichni mě poslali do háje
      // bez vyjádření"). The engine knows exactly WHY it refused - too soon,
      // somebody else, asked too often, afraid, spent, not drawn - so the
      // refuser SAYS it, as a Reacted child of the refusal, which is the same
      // channel every other in-breath answer already uses. The suitor reads
      // "Zpomal trochu. Vždyť tě znám sotva pár dní." instead of a code.
      const refuser = world.character(r.refusedBy ?? to.id);
      const suffix = (r.reasonKey ?? 'bond.refuse.tooSoon').split('.').pop();
      if (refuser && r.eventId) {
        world.emit(
          {
            type: 'Reacted',
            placeId: refuser.placeId,
            actorId: refuser.id,
            targetId: actor.id,
            visibility: 'local',
            salience: 0.35,
            textKey: `say.refuse.${suffix}`,
            textParams: { actor: refuser.name, target: actor.name },
            payload: { to: actor.id, shiftKey: null, shiftParams: {} },
          },
          [{ parentId: r.eventId, kind: 'triggered_by', weight: 1 }],
        );
      }
      return ok(r.eventId ?? '', 'ev.rung.refused', params);
    }
    applyConsequences(world, r.consequences ?? [], r.eventId ?? null, causes);
    return ok(r.eventId ?? '', `ev.rung.${rung}`, params);
  };
}

/**
 * What a rung leaves behind. The relationship engine has already moved every
 * feeling; these are the nine things that reach out into other systems, and
 * they are the whole of what "the world does not depict the act, it simulates
 * what follows" actually means in code.
 */
function applyConsequences(
  world: World,
  consequences: { kind: string; [k: string]: unknown }[],
  eventId: ID | null,
  causes: ID[],
): void {
  for (const c of consequences) {
    switch (c.kind) {
      case 'bond': {
        // `advance` is what the relationship engine actually emits. Reading
        // `bond`/`bondKind` and defaulting to 'lover' meant EVERY bond the
        // ladder ever formed came out a lover - an earned companionship became
        // a love affair, and repeating it stacked nine open lover bonds on one
        // pair. Marriage, betrothal and plain friendship were unreachable.
        const kind = String(c.advance ?? c.bond ?? c.bondKind ?? 'companion');
        createBond(
          world.db,
          world.nextId('bond'),
          kind as BondKind,
          String(c.a ?? ''),
          String(c.b ?? ''),
          world.tick,
          { strength: Number(c.strength ?? 0.4), publicKnowledge: Boolean(c.publicKnowledge) },
        );
        world.emit(
          { type: 'Bond', placeId: null, actorId: String(c.a ?? ''), targetId: String(c.b ?? ''), visibility: c.publicKnowledge ? 'public' : 'private', salience: 0.9, textKey: `ev.bond.${kind}`, textParams: { actor: '', target: '' }, payload: { kind } },
          eventId ? [eventId] : causes,
        );
        break;
      }
      case 'reputation':
        world.addStanding(String(c.who ?? ''), Number(c.delta ?? 0));
        break;
      case 'jealousy':
      case 'regret':
      case 'secret': {
        // A feeling with nobody to tell is still a thing you carry. Secrets go
        // to every holder; regret and jealousy to the one who has it.
        const holders = Array.isArray(c.holders) ? (c.holders as string[]) : [String(c.who ?? '')];
        for (const who of holders.filter(Boolean)) {
          run(
            world.db,
            `INSERT INTO memories (id, character_id, kind, subject_ids, text_key, text_params, salience, emotion, certainty, source, event_id, created_tick, faded)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'witnessed', ?, ?, 0)`,
            world.nextId('mem'),
            who,
            c.kind === 'secret' ? 'SECRET' : c.kind === 'regret' ? 'TRAUMA' : 'RELATIONSHIP',
            j([c.about ?? c.hurtBy ?? '', c.rival ?? ''].filter(Boolean)),
            `mem.${c.kind}`,
            j({ other: String(c.aboutName ?? c.hurtByName ?? ''), third: String(c.rivalName ?? '') }),
            Math.min(1, 0.5 + Number(c.weight ?? 0.4)),
            c.kind === 'jealousy' ? -0.8 : c.kind === 'regret' ? -0.6 : -0.2,
            eventId,
            world.tick,
          );
        }
        break;
      }
      case 'infidelity': {
        // When it is known, the village may say so. When it is NOT known, we
        // write nothing anybody can read - the world knows and the spouse does
        // not, and that gap is the point.
        //
        // NOBODY HAS EVER WITNESSED ONE. `publish` takes a PLACE sixth and was
        // handed the event id, so it swept `charactersAt(<an event id>)` - zero
        // people, every time, since the day it was written. The one fact the
        // village most wants to pass around was published to an empty room.
        //
        // The witnesses are whoever stood where it happened, so ask the event
        // where that was. No place recorded means no room and no witnesses,
        // which is the honest answer rather than a guessed one.
        const where = eventId ? (world.event(eventId)?.placeId ?? null) : null;
        if (c.known && where) {
          publish(world, 'unfaithful', String(c.unfaithful ?? ''), null, 1, where);
        }
        break;
      }
      case 'gossip': {
        // `about` IS A PAIR, and `String([a, b])` is `"ch_hale,ch_dren"`.
        //
        // The proposition takes the two of them apart - who, and with whom -
        // so a comma-joined string was a subject naming nobody. Every belief
        // this ever wrote was about a person who does not exist, which is why
        // none of them could be matched against a name, told to anyone, or
        // acted on. The consequence declares `about: [ID, ID]`; the compiler
        // never checked because this project has no typecheck step.
        const pair = Array.isArray(c.about) ? (c.about as ID[]) : [];
        if (c.teller && pair.length === 2) {
          sawThat(world, String(c.teller), 'unfaithful', pair[0]!, pair[1]!, Number(c.strength ?? 0.5));
        }
        break;
      }
      case 'conception':
        // The event was emitted and nothing carried it. A pregnancy is a state
        // a woman is IN for nine months, not a line in a log - it shows, it
        // wears on her, and one day it ends with a person. This is where it
        // starts being true.
        conceive(
          world.db,
          String(c.motherId ?? ''),
          c.fatherId ? String(c.fatherId) : null,
          world.tick,
          world.rng,
          1,
        );
        world.emit(
          { type: 'Conceived', placeId: null, actorId: String(c.motherId ?? ''), targetId: String(c.fatherId ?? ''), visibility: 'private', salience: 0.95, textKey: 'ev.conceived', textParams: {}, payload: { dueTick: Number(c.dueTick ?? 0) } },
          eventId ? [eventId] : causes,
        );
        break;
      default:
        // bondStrengthened and anything added later: the relationship engine
        // has already written it. Nothing for us to do.
        break;
    }
  }
}

/**
 * Consent, for a mind the world does not model.
 *
 * A native's willingness is computed from what they feel. A human's and an
 * external mind's is not computed at all - it is ASKED, and until they answer
 * the rung does not advance. This is the last line of the constitution's §VII
 * and the one thing no amount of accumulated feeling may cross.
 */
function consentFor(world: World, actor: Character, to: Character): Record<string, boolean> | undefined {
  const given: Record<string, boolean> = {};
  // THE ONE WHO REACHES OUT HAS ALREADY ANSWERED.
  //
  // This used to wait for consent from BOTH non-native parties - including the
  // human who just pressed the button. A player's own flirt stalled in
  // `awaiting_consent` from the player themself, which broke the whole romance
  // ladder for every human being in the game. Choosing the act IS the
  // initiator's consent; the only person the world must never answer for is
  // the non-native being reached FOR.
  given[actor.id] = true;
  for (const c of [to]) {
    if (c.mind === 'native') continue;
    const answered = one<{ n: number }>(
      world.db,
      `SELECT COUNT(*) AS n FROM events
        WHERE type = 'Responded' AND actor_id = ? AND target_id = ?
          AND tick >= ? AND json_extract(payload, '$.stance') = 'accept'`,
      c.id, c.id === actor.id ? to.id : actor.id, world.tick - 4,
    );
    if ((answered?.n ?? 0) > 0) given[c.id] = true;
  }
  return Object.keys(given).length > 0 ? given : undefined;
}

/** Put the question to them, in a form they can actually answer. */
function askForConsent(world: World, actor: Character, to: Character, rung: string, whom: ID): void {
  const asked = whom === actor.id ? to : actor;
  run(
    world.db,
    `INSERT INTO messages (id, from_id, to_id, text, register, claim_id, sent_tick, deliver_tick, delivered, spoken)
     VALUES (?, ?, ?, '', 'plain', NULL, ?, ?, 0, 1)`,
    world.nextId('msg'), asked.id, whom, world.tick, world.tick,
  );
  world.emit(
    {
      type: 'RungAsked',
      placeId: actor.placeId,
      actorId: asked.id,
      targetId: whom,
      visibility: 'local',
      salience: 0.7,
      textKey: 'ev.rung.asked',
      textParams: { actor: asked.name, target: world.character(whom)?.name ?? '' },
      payload: { rung },
    },
    [],
  );
}

/**
 * The work is done: the parish buys what it still needs from whoever in the
 * village actually has it, the building rises, and whatever is left over goes
 * back into the common purse. Nothing is destroyed at any point.
 *
 * Buying the materials here rather than at commissioning time is deliberate.
 * It means a standing public work is standing DEMAND - somebody who holds wood
 * has a buyer with money, which is exactly the pressure the village needed to
 * grow a trade in the first place.
 */
function finishCommission(world: World, commissionId: string, place: Place, causeEventId: ID): void {
  const com = one<{ id: string; fund: number; materials: string; target_level: number }>(
    world.db, 'SELECT * FROM commissions WHERE id = ?', commissionId,
  );
  if (!com) return;
  let fund = com.fund;
  let materials: Record<string, number> = {};
  try {
    materials = JSON.parse(com.materials) as Record<string, number>;
  } catch {
    /* a commission with unreadable materials still gets built */
  }

  const bought: string[] = [];
  for (const [good, want] of Object.entries(materials)) {
    let left = want;
    const holders = all<{ owner_id: string; qty: number }>(
      world.db,
      `SELECT i.owner_id, i.qty FROM inventory i
        JOIN characters c ON c.id = i.owner_id
       WHERE i.good = ? AND i.qty > 0 AND c.alive = 1
       ORDER BY i.qty DESC LIMIT 6`,
      good,
    );
    const price = REFERENCE_PRICE[good] ?? 1;
    for (const h of holders) {
      if (left <= 0 || fund < price) break;
      const take = Math.min(left, h.qty, Math.floor(fund / price));
      if (take <= 0) continue;
      const paid = Math.round(take * price * 10) / 10;
      world.addStock(h.owner_id, good as Good, -take);
      world.addCoin(h.owner_id, paid);
      fund -= paid;
      left -= take;
      bought.push(`${take} ${good}`);
    }
  }

  const level = raiseLevel(world.db, place.id);
  // Whatever was not needed goes back where it came from.
  if (fund > 0) addToTreasury(world.db, Math.round(fund * 10) / 10);
  run(world.db, 'UPDATE commissions SET fund = 0, closed_tick = ? WHERE id = ?', world.tick, com.id);

  const bailiff = one<{ id: string; name: string }>(
    world.db, "SELECT id, name FROM characters WHERE office = 'bailiff' AND alive = 1",
  );
  if (bailiff) world.addStanding(bailiff.id, 0.15);

  const params = { place: place.name, level, actor: bailiff ? bailiff.name : place.name };
  world.emit(
    {
      type: 'PublicWorks',
      placeId: place.id,
      actorId: bailiff ? bailiff.id : null,
      visibility: 'public',
      salience: 0.85,
      textKey: 'ev.publicWorks',
      textParams: params,
      // No `coin` field: this event no longer destroys anything, and the
      // conservation test reads that key to decide what was legitimately burnt.
      payload: { level, bought, returned: Math.round(fund * 10) / 10 },
    },
    [causeEventId],
  );
}

/**
 * One swing of the ladder: capacity against capacity, an outcome that is
 * never certain, an injury that is a fact, and - only with steel out - the
 * small ugly chance that it ends everything. The brawl and its initiator
 * are already on the record before this is called.
 */
function oneExchange(
  world: World, actor: Character, to: Character, brawl: Brawl,
  salience: number, causes: { parentId: ID; kind: CausalEdgeKind; weight?: number }[],
): ExecResult {
  const myRow = one<{ stance: string }>(
    world.db, 'SELECT stance FROM brawlers WHERE brawl_id = ? AND character_id = ?', brawl.id, actor.id,
  );
  const theirRow = one<{ stance: string }>(
    world.db, 'SELECT stance FROM brawlers WHERE brawl_id = ? AND character_id = ?', brawl.id, to.id,
  );
  const steel = myRow?.stance === 'armed' && world.stock(actor.id, 'knife' as Good) >= 1;
  const res = exchange(world, actor, to, {
    steel,
    defenderCovering: theirRow?.stance === 'defend',
  });
  answered(world.db, actor.id);
  run(world.db, "UPDATE brawlers SET stance = ? WHERE brawl_id = ? AND character_id = ? AND stance != 'armed'", 'press', brawl.id, actor.id);

  const KEY: Record<string, string> = {
    miss: 'ev.struckMiss', blocked: 'ev.struckBlocked', minor_hit: 'ev.struckMinor',
    solid_hit: 'ev.struckSolid', knockdown: 'ev.knockedDown',
  };
  const key = res.fatal ? 'ev.struckDown' : KEY[res.outcome];
  const params = { actor: actor.name, target: to.name, what: res.injury ? `inj.${res.injury.kind}` : '' };
  const eventId = world.emit(
    {
      type: 'Struck', placeId: actor.placeId, actorId: actor.id, targetId: to.id,
      visibility: 'public', salience: res.fatal ? 1 : Math.max(salience, res.injury ? 0.75 : 0.55),
      textKey: key, textParams: params,
      payload: { brawlId: brawl.id, outcome: res.outcome, steel, injury: res.injury?.kind ?? null, fatal: res.fatal },
    },
    causes,
  );

  if (res.fatal) {
    leaveTheBrawl(world.db, brawl.id, to.id, 'down');
    die(world.db, to.id, world.tick, 'violence');
    world.emit(
      { type: 'Died', placeId: to.placeId, actorId: to.id, visibility: 'public', salience: 1, textKey: 'ev.diedViolence', textParams: { actor: to.name } },
      [{ parentId: eventId, kind: 'triggered_by', weight: 1 }],
    );
  } else {
    react(world, to.id, actor.id, { kind: 'threaten' }, eventId, {
      key: 'mem.struck', params: { other: actor.name }, kind: 'TRAUMA', emotion: res.injury ? -0.85 : -0.6,
    });
    if (res.outcome === 'knockdown') {
      leaveTheBrawl(world.db, brawl.id, to.id, 'down');
    } else if (to.mind !== 'native') {
      callToAnswer(world.db, to.id, brawl.id, actor.id, world.tick);
    }
  }
  settleIfDone(world, brawl);
  return ok(eventId, key, params);
}

const HANDLERS: Record<string, Handler> = {
  /**
   * Building something better. Coin alone will not do it: it takes materials
   * and days, and if you do not own the place you are only allowed to improve
   * it out of the public purse, which means holding the office.
   */
  improve: ({ world, actor, salience, causes }) => {
    const place = world.place(actor.placeId);
    if (!place) return { ok: false, code: 'no_place', reason: 'Nowhere.' };
    const mine = place.ownerId === actor.id;
    if (!mine) return { ok: false, code: 'not_owner', reason: `${place.name} is not yours to build on.` };
    if (place.level >= MAX_LEVEL) {
      return { ok: false, code: 'at_best', reason: `${place.name} cannot be bettered.` };
    }
    const cost = improvementCost(place.level);
    const mats = materialsOf(world.db, actor.id);
    if (actor.coin < cost.coin) {
      return { ok: false, code: 'no_coin', reason: `That needs ${cost.coin} coin.` };
    }
    if (mats.wood < cost.wood || mats.tools < cost.tools) {
      return {
        ok: false,
        code: 'no_materials',
        reason: `That needs ${cost.wood} wood and ${cost.tools} tools.`,
      };
    }
    world.addCoin(actor.id, -cost.coin);
    world.addStock(actor.id, 'wood', -cost.wood);
    if (cost.tools > 0) world.addStock(actor.id, 'tools', -cost.tools);
    const level = raiseLevel(world.db, place.id);
    world.addStanding(actor.id, 0.1);
    const params = { actor: actor.name, place: place.name, level };
    return ok(
      world.emit(
        {
          type: 'Improved',
          placeId: place.id,
          actorId: actor.id,
          visibility: 'public',
          salience: Math.max(salience, 0.7),
          textKey: 'ev.improved',
          textParams: params,
          payload: { level, cost },
        },
        causes,
      ),
      'ev.improved',
      params,
    );
  },

  /**
   * Taking a share of what everyone holds. The office allows it; nothing makes
   * it popular. What it costs the man who ordered it scales with how hard he
   * pressed, and the village remembers.
   */
  levy_tax: ({ world, actor, intent, salience, causes }) => {
    if (actor.office !== 'bailiff') {
      return { ok: false, code: 'no_office', reason: 'Only the bailiff may levy.' };
    }
    if (world.tick - lastLevyTick(world.db) < LEVY_COOLDOWN) {
      return { ok: false, code: 'too_soon', reason: 'The village has been taxed recently enough.' };
    }
    const rate = Math.max(0.02, Math.min(0.35, num(intent.params.rate, 0.1)));
    const before = treasury(world.db);
    const paid = levy(world.db, rate, [actor.id]);
    markLevy(world.db, world.tick);
    const raised = Math.round((treasury(world.db) - before) * 10) / 10;

    const bite = levyBite(rate);
    world.addStanding(actor.id, -bite * 0.25);

    const params = {
      actor: actor.name,
      rate: Math.round(rate * 100),
      coin: raised,
    };
    const eventId = world.emit(
      {
        type: 'TaxLevied',
        placeId: null,
        actorId: actor.id,
        visibility: 'public',
        salience: Math.max(salience, 0.6 + bite * 0.3),
        textKey: 'ev.taxLevied',
        textParams: params,
        payload: { rate, raised, payers: paid.length },
      },
      causes,
    );

    // Everybody who paid feels it, and the poorest feel it most.
    for (const p of paid) {
      if (p.paid <= 0) continue;
      const payer = world.character(p.characterId);
      if (!payer) continue;
      const hurt = clamp01(p.paid / Math.max(1, payer.coin + p.paid));
      // THE TAX LEAVES A RECEIPT. John lost ten coin and only learned it by
      // counting his purse - the levy was one public sentence with no line in
      // anybody's own stream. Every payer now gets a targeted event, so
      // "Co udělali tobě" says who took what and by what right.
      world.emit(
        {
          type: 'Taxed',
          placeId: payer.placeId,
          actorId: actor.id,
          targetId: p.characterId,
          visibility: 'local',
          salience: Math.min(0.75, 0.35 + hurt * 0.5),
          textKey: 'ev.taxedYou',
          textParams: { actor: actor.name, target: payer.name, coin: Math.round(p.paid * 10) / 10, rate: Math.round(rate * 100) },
        },
        [{ parentId: eventId, kind: 'triggered_by', weight: 1 }],
      );
      react(
        world,
        p.characterId,
        actor.id,
        { kind: 'seized', severity: Math.min(0.8, bite * 0.5 + hurt * 0.5) },
        eventId,
      );
    }
    return ok(eventId, 'ev.taxLevied', params);
  },

  /**
   * Spending the public purse on something everybody uses. This is the half of
   * taxation that makes the other half bearable, and the only way the treasury
   * ever empties.
   */
  public_works: ({ world, actor, intent, salience, causes }) => {
    if (actor.office !== 'bailiff') {
      return { ok: false, code: 'no_office', reason: 'Only the bailiff may spend the treasury.' };
    }
    const place = world.place(String(intent.params.place));
    if (!place) return { ok: false, code: 'no_place', reason: 'No such place.' };
    if (place.level >= MAX_LEVEL) {
      return { ok: false, code: 'at_best', reason: `${place.name} cannot be bettered.` };
    }
    const cost = improvementCost(place.level);
    if (treasury(world.db) < cost.coin) {
      return { ok: false, code: 'no_treasury', reason: `The treasury holds too little; that needs ${cost.coin}.` };
    }
    const open = one<{ id: string }>(
      world.db,
      'SELECT id FROM commissions WHERE place_id = ? AND closed_tick IS NULL',
      place.id,
    );
    if (open) {
      return { ok: false, code: 'already_commissioned', reason: `Work is already under way at ${place.name}.` };
    }

    // The coin leaves the treasury but does NOT leave the world. It becomes a
    // fund that pays wages to whoever turns up and buys materials from whoever
    // has them - which is the whole point of collecting it in the first place.
    addToTreasury(world.db, -cost.coin);
    const wage = customaryWage(place.kind);
    const labourNeed = Math.max(2, Math.round((cost.coin * 0.6) / wage));
    run(
      world.db,
      `INSERT INTO commissions (id, place_id, target_level, fund, labour_need, labour_done, materials, wage, opened_tick)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      world.nextId('com'),
      place.id,
      place.level + 1,
      cost.coin,
      labourNeed,
      j({ wood: cost.wood, tools: cost.tools }),
      wage,
      world.tick,
    );

    // Commissioning it is the political act; finishing it is what earns the
    // standing, so the bailiff gets only part of it here.
    world.addStanding(actor.id, 0.08);
    const params = { actor: actor.name, place: place.name, coin: cost.coin, shifts: labourNeed };
    return ok(
      world.emit(
        {
          type: 'PublicWorksCommissioned',
          placeId: place.id,
          actorId: actor.id,
          visibility: 'public',
          salience: Math.max(salience, 0.7),
          textKey: 'ev.publicWorksCommissioned',
          textParams: params,
          payload: { fund: cost.coin, labourNeed, wage },
        },
        causes,
      ),
      'ev.publicWorksCommissioned',
      params,
    );
  },

  // -------------------------------------------------------------------------
  // THE ESCALATION LADDER (src/world/combat.ts).
  //
  // `assault` below stays the starving robbery. These verbs are pride,
  // jealousy and ale: threaten (above) -> shove -> strike -> steel, with
  // defend / flee / yield / intervene beside them. One brawl per place,
  // an immutable initiator, injuries instead of hit points, and a struck
  // human is ASKED before anyone swings on their behalf.
  // -------------------------------------------------------------------------

  shove: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    if (to.id === actor.id) return { ok: false, code: 'self', reason: 'Not on yourself.' };
    const { brawl, causeEventId } = intoTheBrawl(world, actor, to, 2);
    const allCauses = causeEventId
      ? [...causes, { parentId: causeEventId, kind: 'triggered_by' as CausalEdgeKind, weight: 1 }]
      : causes;

    // A big enough gap in condition and the shove alone puts a man down.
    const gap = combatCapacity(world, actor).value - combatCapacity(world, to).value;
    const down = world.rng.chance(Math.max(0, gap) * 0.4);
    world.addStanding(actor.id, -0.06);

    const params = { actor: actor.name, target: to.name };
    const eventId = world.emit(
      { type: 'Shoved', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'public', salience: Math.max(salience, 0.6), textKey: down ? 'ev.shovedDown' : 'ev.shoved', textParams: params, payload: { brawlId: brawl.id, down } },
      allCauses,
    );
    react(world, to.id, actor.id, { kind: 'threaten' }, eventId, {
      key: 'mem.shoved', params: { other: actor.name }, kind: 'TRAUMA', emotion: -0.5,
    });
    if (to.mind !== 'native' && !down) callToAnswer(world.db, to.id, brawl.id, actor.id, world.tick);
    if (down) { leaveTheBrawl(world.db, brawl.id, to.id, 'down'); settleIfDone(world, brawl); }
    return ok(eventId, down ? 'ev.shovedDown' : 'ev.shoved', params);
  },

  strike: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    if (to.id === actor.id) return { ok: false, code: 'self', reason: 'Not on yourself.' };
    const { brawl, causeEventId } = intoTheBrawl(world, actor, to, 3);
    const allCauses = causeEventId
      ? [...causes, { parentId: causeEventId, kind: 'triggered_by' as CausalEdgeKind, weight: 1 }]
      : causes;
    return oneExchange(world, actor, to, brawl, salience, allCauses);
  },

  fight_back: ({ world, actor, intent, salience, causes }) => {
    // Answering violence with violence. The target defaults to whoever the
    // world is waiting on you about; the initiator of the brawl NEVER moves.
    const brawl = brawlOf(world.db, actor.id);
    if (!brawl) return { ok: false, code: 'no_fight', reason: 'Nobody is fighting you.' };
    const named = String(intent.params.to ?? '');
    const mySide = sideOf(world.db, brawl.id, actor.id) ?? 2;
    const foe = named
      ? world.character(named)
      : (() => {
          const row = one<{ character_id: ID }>(
            world.db,
            `SELECT character_id FROM brawlers WHERE brawl_id = ? AND out IS NULL AND side > 0 AND side != ? LIMIT 1`,
            brawl.id, mySide,
          );
          return row ? world.character(row.character_id) : null;
        })();
    if (!foe || foe.placeId !== actor.placeId) return { ok: false, code: 'no_target', reason: 'Nobody left to answer.' };
    answered(world.db, actor.id);
    enlist(world, brawl, actor.id, mySide, 'press');
    return oneExchange(world, actor, foe, brawl, salience, causes);
  },

  defend: ({ world, actor, intent: _intent, salience, causes }) => {
    const brawl = brawlOf(world.db, actor.id);
    if (!brawl) return { ok: false, code: 'no_fight', reason: 'Nobody is fighting you.' };
    run(world.db, 'UPDATE brawlers SET stance = ? WHERE brawl_id = ? AND character_id = ?', 'defend', brawl.id, actor.id);
    answered(world.db, actor.id);
    const params = { actor: actor.name };
    return ok(
      world.emit(
        { type: 'CoveredUp', placeId: actor.placeId, actorId: actor.id, visibility: 'local', salience: Math.min(salience, 0.3), textKey: 'ev.coveredUp', textParams: params, payload: { brawlId: brawl.id } },
        causes,
      ),
      'ev.coveredUp', params,
    );
  },

  draw_weapon: ({ world, actor, intent: _intent, salience, causes }) => {
    const brawl = brawlOf(world.db, actor.id);
    if (!brawl) return { ok: false, code: 'no_fight', reason: 'There is no fight to change.' };
    if (world.stock(actor.id, 'knife' as Good) < 1) {
      return { ok: false, code: 'no_weapon', reason: `${actor.name} carries no knife.` };
    }
    run(world.db, 'UPDATE brawlers SET stance = ? WHERE brawl_id = ? AND character_id = ?', 'armed', brawl.id, actor.id);
    run(world.db, 'UPDATE brawls SET escalation = 4 WHERE id = ?', brawl.id);
    answered(world.db, actor.id);
    world.addStanding(actor.id, -0.15);
    const params = { actor: actor.name };
    const eventId = world.emit(
      { type: 'WeaponDrawn', placeId: actor.placeId, actorId: actor.id, visibility: 'public', salience: Math.max(salience, 0.95), textKey: 'ev.weaponDrawn', textParams: params, payload: { brawlId: brawl.id } },
      causes,
    );
    // Steel is psychology before it is anything else: everyone standing there
    // feels it, friend and enemy alike.
    for (const w of world.charactersAt(actor.placeId)) {
      if (w.id === actor.id) continue;
      react(world, w.id, actor.id, { kind: 'threaten' }, eventId);
    }
    return ok(eventId, 'ev.weaponDrawn', params);
  },

  flee_fight: ({ world, actor, intent: _intent, salience, causes }) => {
    const brawl = brawlOf(world.db, actor.id);
    if (!brawl) return { ok: false, code: 'no_fight', reason: 'Nothing to run from.' };
    answered(world.db, actor.id);
    const mySide = sideOf(world.db, brawl.id, actor.id) ?? 2;
    leaveTheBrawl(world.db, brawl.id, actor.id, 'fled');

    // Running mostly works. Sometimes the room is small and a blow lands on
    // the way out - and you are still out; a parting hit does not re-enlist you.
    const foeRow = one<{ character_id: ID }>(
      world.db,
      `SELECT character_id FROM brawlers WHERE brawl_id = ? AND out IS NULL AND side > 0 AND side != ? LIMIT 1`,
      brawl.id, mySide,
    );
    let partingWound: string | null = null;
    if (foeRow && world.rng.chance(0.25)) {
      const w = woundSomebody(world, actor.id, 'bruised', foeRow.character_id);
      partingWound = w ? w.kind : null;
    }
    const key = partingWound ? 'ev.fledFightHit' : 'ev.fledFight';
    const params = { actor: actor.name, what: partingWound ? `inj.${partingWound}` : '' };
    const eventId = world.emit(
      { type: 'FledFight', placeId: actor.placeId, actorId: actor.id, visibility: 'public', salience: Math.max(salience, 0.5), textKey: key, textParams: params, payload: { brawlId: brawl.id } },
      causes,
    );
    settleIfDone(world, brawl);
    return ok(eventId, key, params);
  },

  yield: ({ world, actor, intent: _intent, salience, causes }) => {
    const brawl = brawlOf(world.db, actor.id);
    if (!brawl) return { ok: false, code: 'no_fight', reason: 'Nothing to yield in.' };
    answered(world.db, actor.id);
    const mySide = sideOf(world.db, brawl.id, actor.id) ?? 2;
    leaveTheBrawl(world.db, brawl.id, actor.id, 'yielded');
    world.addStanding(actor.id, -0.04);
    const foeRow = one<{ character_id: ID }>(
      world.db,
      `SELECT character_id FROM brawlers WHERE brawl_id = ? AND out IS NULL AND side > 0 AND side != ? LIMIT 1`,
      brawl.id, mySide,
    );
    const foe = foeRow ? world.character(foeRow.character_id) : null;
    const params = { actor: actor.name, target: foe ? foe.name : '' };
    const eventId = world.emit(
      { type: 'Yielded', placeId: actor.placeId, actorId: actor.id, targetId: foe?.id ?? null, visibility: 'public', salience: Math.max(salience, 0.5), textKey: 'ev.yielded', textParams: params, payload: { brawlId: brawl.id } },
      causes,
    );
    settleIfDone(world, brawl);
    return ok(eventId, 'ev.yielded', params);
  },

  intervene: ({ world, actor, intent, salience, causes }) => {
    ensureCombatTables(world.db);
    const brawl = activeBrawlAt(world.db, actor.placeId);
    if (!brawl) return { ok: false, code: 'no_fight', reason: 'There is no fight here.' };
    const protectId = String(intent.params.protect ?? '');
    if (protectId) {
      // Taking a side. You join your friend's side of the line, and the
      // village will remember whose side that was.
      const side = sideOf(world.db, brawl.id, protectId);
      if (side === null) return { ok: false, code: 'no_target', reason: 'They are not in this fight.' };
      enlist(world, brawl, actor.id, side, 'press');
      const friend = world.character(protectId);
      const params = { actor: actor.name, target: friend ? friend.name : '' };
      const eventId = world.emit(
        { type: 'Intervened', placeId: actor.placeId, actorId: actor.id, targetId: protectId, visibility: 'public', salience: Math.max(salience, 0.6), textKey: 'ev.intervened', textParams: params, payload: { brawlId: brawl.id, side } },
        causes,
      );
      if (friend) {
        react(world, friend.id, actor.id, { kind: 'publicSupport' }, eventId, {
          key: 'mem.protected', params: { other: actor.name }, kind: 'KINDNESS', emotion: 0.7,
        });
      }
      return ok(eventId, 'ev.intervened', params);
    }
    // Stepping between them. Enough cool heads and the fight comes apart.
    enlist(world, brawl, actor.id, 0, 'stop');
    const params = { actor: actor.name };
    const eventId = world.emit(
      { type: 'SteppedBetween', placeId: actor.placeId, actorId: actor.id, visibility: 'public', salience: Math.max(salience, 0.55), textKey: 'ev.steppedBetween', textParams: params, payload: { brawlId: brawl.id } },
      causes,
    );
    const outcome = settleIfDone(world, brawl);
    if (outcome === 'separated') {
      world.emit(
        { type: 'BrawlSeparated', placeId: actor.placeId, actorId: actor.id, visibility: 'public', salience: 0.6, textKey: 'ev.brawlSeparated', textParams: {} },
        [{ parentId: eventId, kind: 'triggered_by', weight: 1 }],
      );
      world.addStanding(actor.id, 0.06);
    }
    return ok(eventId, 'ev.steppedBetween', params);
  },

  /**
   * Setting upon somebody. Four things can come of it and none is promised:
   * you take what you needed, you are driven off, you kill, or you are killed.
   * The starving attack because they have stopped weighing the risk, not
   * because hunger has made them strong - it has made them weaker.
   */
  assault: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    if (to.id === actor.id) return { ok: false, code: 'self', reason: 'Not on yourself.' };

    const mine = starvationOf(world.db, actor.id, world.tick);
    const theirs = starvationOf(world.db, to.id, world.tick);
    const bystanders = world.charactersAt(actor.placeId).filter((c) => c.id !== actor.id && c.id !== to.id).length;
    const fight = resolveFight(
      world.rng,
      actor,
      to,
      mine,
      theirs,
      bystanders,
      world.inventory(actor.id),
      world.inventory(to.id),
    );

    // What was taken, if anything. Food first: that is usually the point.
    let took = '';
    if (fight.attackerWon) {
      const food = (['bread', 'grain', 'flour'] as Good[]).find((g) => world.stock(to.id, g) >= 1);
      if (food) {
        world.addStock(to.id, food, -1);
        world.addStock(actor.id, food, 1);
        took = food;
        // Taken and eaten there and then - which is the whole bargain the
        // fifth day offers: a week of life against what it costs you.
        world.addStock(actor.id, food, -1);
        ate(world.db, actor.id, food, world.tick);
      } else if (to.coin >= 2) {
        const purse = Math.min(to.coin, 6);
        world.addCoin(to.id, -purse);
        world.addCoin(actor.id, purse);
        took = 'coin';
      }
    }

    world.setTruth('stole', actor.id, took || 'assault', 1);
    world.addStanding(actor.id, -0.28);

    const key = fight.attackerDied
      ? 'ev.assaultAttackerDied'
      : fight.defenderDied
        ? 'ev.assaultDefenderDied'
        : fight.attackerWon
          ? (took ? 'ev.assaultTook' : 'ev.assaultBeat')
          : 'ev.assaultDrivenOff';
    const params = {
      actor: actor.name,
      target: to.name,
      what: took ? `good.${took}` : '',
    };

    const eventId = world.emit(
      {
        type: 'Assaulted',
        placeId: actor.placeId,
        actorId: actor.id,
        targetId: to.id,
        visibility: 'public',
        salience: fight.attackerDied || fight.defenderDied ? 1 : Math.max(salience, 0.8),
        textKey: key,
        textParams: params,
        payload: { ...fight, took },
      },
      causes,
    );

    // Everyone standing there saw it, and remembers who did it.
    for (const w of world.charactersAt(actor.placeId)) {
      if (w.id === actor.id) continue;
      sawThat(world, w.id, 'stole', actor.id, took || 'assault', 1);
    }

    if (fight.defenderDied) {
      die(world.db, to.id, world.tick, 'violence');
      world.emit(
        { type: 'Died', placeId: to.placeId, actorId: to.id, visibility: 'public', salience: 1, textKey: 'ev.diedViolence', textParams: { actor: to.name } },
        [{ parentId: eventId, kind: 'triggered_by', weight: 1 }],
      );
    } else {
      react(world, to.id, actor.id, { kind: 'threaten' }, eventId, {
        key: 'mem.assaulted',
        params: { other: actor.name },
        kind: 'TRAUMA',
        emotion: -0.95,
      });
    }

    if (fight.attackerDied) {
      die(world.db, actor.id, world.tick, 'violence');
      world.emit(
        { type: 'Died', placeId: actor.placeId, actorId: actor.id, visibility: 'public', salience: 1, textKey: 'ev.diedViolence', textParams: { actor: actor.name } },
        [{ parentId: eventId, kind: 'triggered_by', weight: 1 }],
      );
    }

    return ok(eventId, key, params);
  },

  /**
   * Telling somebody what you believe. Not what is true - what YOU believe,
   * with your confidence in it, weakened again by how far they trust you. This
   * is the only way a fact travels between people who were not both there.
   */
  gossip: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const about = String(intent.params.about);

    // `about` names a proposition the speaker holds. Anything they do not
    // actually believe cannot be passed on - you can lie, but `lie` is a
    // different act with a different cost.
    const held = socialKnowledge(world, actor.id, 40).find(
      (k) => `${k.kind}:${k.subject}:${k.object ?? ''}` === about || k.propositionId === about,
    );
    if (!held) return { ok: false, code: 'nothing_to_tell', reason: 'You do not believe anything of the sort.' };

    const trust = getRelationship(world.db, to.id, actor.id).dims.trust;

    // A CLAIM IS NOT A BELIEF AND NOT A FACT (ADR-0016, I-3).
    //
    // Until now a telling left no trace of itself: the hearer's belief moved
    // and the statement that moved it vanished, so "Josef says Vaclav is
    // unfaithful" could only ever be stored as "Vaclav is unfaithful". A
    // village that cannot hold the difference has no attribution, no way to
    // trace a story back, and nowhere to record a lie when `lie` arrives -
    // `deceptive` is the column that waits for it.
    //
    // The row is written BEFORE the hearing and independently of it. A
    // statement was made whether or not it was believed: `heardThat` may well
    // refuse it as weaker than what the hearer already saw, and the claim
    // still happened.
    const claimId = world.nextId('claim');
    run(
      world.db,
      `INSERT INTO claims (id, proposition_id, value, asserted_by, heard_from, confidence, deceptive, hops, created_tick)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      claimId,
      held.propositionId,
      held.value,
      actor.id,
      // Who the speaker had it from. NULL means they saw it themselves.
      held.sourceCharacterId,
      held.confidence,
      // Distance from the witness at the moment of asserting; the hearer's
      // belief lands one further out than this.
      held.hops,
      world.tick,
    );
    // `messages.claim_id` has had a column and no writer since ADR-0002. The
    // text stays empty on purpose: what was said in words is the voice layer's
    // business and the model may not author the record of a fact (I-2). This
    // row is the utterance's identity, not its wording, and it is already
    // delivered because it was said to the man's face.
    run(
      world.db,
      `INSERT INTO messages (id, from_id, to_id, text, register, claim_id, sent_tick, deliver_tick, delivered, spoken)
       VALUES (?, ?, ?, '', 'plain', ?, ?, ?, 1, 1)`,
      world.nextId('msg'), actor.id, to.id, claimId, world.tick, world.tick,
    );

    // What he already made of it, before this mouth. A second telling of a
    // story he half believed is worth the difference and not the whole of it.
    const before = whatTheyThink(world, to.id, held.propositionId);

    // The hearer inherits the speaker's doubt and their own distrust, and the
    // story is one mouth further from whoever saw it than it was a moment ago.
    const landed = heardThat(
      world, to.id, actor.id, held.propositionId, held.value, trust, held.confidence, held.hops,
    );

    const subject = world.character(held.subject);
    const object = held.object ? world.character(held.object) : null;
    const params = {
      actor: actor.name,
      target: to.name,
      subject: subject ? subject.name : '?',
      object: object ? object.name : String(held.object ?? ''),
    };
    const eventId = world.emit(
      {
        type: 'Gossiped',
        placeId: actor.placeId,
        actorId: actor.id,
        targetId: to.id,
        visibility: 'local',
        salience,
        textKey: held.kind === 'works_for' ? 'ev.gossipWorksFor' : 'ev.gossip',
        textParams: params,
        // Everything here describes the claim AS SPOKEN - the teller's own
        // confidence and the teller's own distance from whoever saw it. What
        // the hearer ended up holding is on their belief row, not in this
        // payload, and mixing the two frames would make `voiceRumour` render a
        // witness as a man repeating something he was told.
        payload: {
          proposition: held.propositionId,
          claim: claimId,
          landed,
          confidence: held.confidence,
          hops: held.hops,
        },
      },
      causes,
    );
    react(world, to.id, actor.id, { kind: 'converse', register: 'plain' }, eventId);

    // AND WHAT IT COSTS TO HAVE HEARD IT.
    //
    // Read back off the hearer's own row rather than off the claim: what he
    // ended up holding is his, and it is the credence he actually arrived at
    // - the speaker's doubt, his own distrust of that mouth, and the distance
    // from whoever saw the thing - that decides how far his feeling moves.
    //
    // A `stole` proposition can name the man who was ROBBED rather than the
    // one who took it, at value 0: the owner counting his stores short and
    // not knowing whose hand it was (`steal`, below). So which WAY it points
    // is read before any of this is treated as a charge, or every robbed man
    // in the village ends up with the parish against him. That two-sided form
    // is `stole`'s alone; every other kind here is written as a strength
    // between 0 and 1 - an `unfaithful` a witness rated 0.45 is a charge, and
    // testing it against the middle would quietly throw it away.
    //
    // The telling is the cause and is passed as one, so the shift is on the
    // relationship's own `last_cause` and answerable later without anybody
    // reconstructing it (I-6).
    const heldNow = landed ? whatTheyThink(world, to.id, held.propositionId) : null;
    const accuses = heldNow && (held.kind === 'stole' ? heldNow.value > 0.5 : heldNow.value > 0);
    if (heldNow && accuses && subject) {
      learnedIllOf(
        world.db, to.id, subject.id, held.kind,
        heldNow.confidence - (before ? before.confidence : 0),
        eventId, world.tick,
      );
    }
    return ok(eventId, held.kind === 'works_for' ? 'ev.gossipWorksFor' : 'ev.gossip', params);
  },

  /**
   * Asking for work. The other half of the labour market: until this existed,
   * somebody with nothing could only stand about and hope to be noticed by a
   * person who happened to own a building.
   */
  seek_work: ({ world, actor, intent, salience, causes }) => {
    const place = world.place(actor.placeId);
    if (!place) return { ok: false, code: 'no_place', reason: 'Nowhere.' };
    const askedId = intent.params.from ? String(intent.params.from) : place.ownerId;
    if (!askedId) return { ok: false, code: 'no_employer', reason: `Nobody owns ${place.name}.` };
    // ONLY THE MASTER OF THE HOUSE HIRES FOR THE HOUSE. Asking any bystander
    // created employment at a place they did not own - John was taken on at
    // Tovin's cafe by Ona Vell, who owns nothing, and every shift would have
    // filled HER stores from HIS counter. The world refuses politely and says
    // whose door to knock on.
    if (askedId !== place.ownerId) {
      const owner = place.ownerId ? world.character(place.ownerId) : null;
      return {
        ok: false,
        code: 'not_their_house',
        reason: owner
          ? `${world.character(askedId)?.name ?? 'They'} cannot take you on at ${place.name} - it is ${owner.name}'s house.`
          : `Nobody owns ${place.name}; there is no work to be given here.`,
      };
    }
    if (askedId === actor.id) return { ok: false, code: 'self', reason: 'You already work for yourself.' };
    const asked = world.character(askedId);
    if (!asked || !asked.alive) return { ok: false, code: 'no_employer', reason: 'Nobody to ask.' };
    if (asked.placeId !== actor.placeId) {
      return { ok: false, code: 'not_present', reason: `${asked.name} is not here.` };
    }
    if (employmentOf(world.db, actor.id)) {
      return { ok: false, code: 'already_hired', reason: 'You already have work.' };
    }

    const taken = staffAt(world.db, place.id).length;
    const room = place.workSlots > taken;
    const rel = getRelationship(world.db, asked.id, actor.id).dims;
    // WHAT HE OFFERS DEPENDS ON HOW BADLY HE NEEDS THE SHIFT.
    //
    // This was `const wage = 3`, and a constant is exactly what this world is
    // not allowed to have where a consequence will do. The same walk to the
    // same well is worth four coin in a week when the oven is cold and two in
    // a week when the yard is full, and a man reads that number and decides
    // whether to get up. `hire` has priced a shift this way for some time;
    // being ASKED rather than offered went on paying a flat three.
    let shortOf = 0;
    for (const [g, want] of Object.entries(recipeOf(world, place.kind)?.inputs ?? {})) {
      if (world.stock(asked.id, g as Good) < (want ?? 0)) shortOf += 1;
    }
    const wage = Math.min(
      Math.max(1, Math.floor(asked.coin / 3)),
      Math.round((customaryWage(place.kind) + shortOf * 1.5) * 10) / 10,
    );
    // Whether they say yes is THEIR decision, made on their feelings and their
    // purse - not on the asker's need.
    //
    // NEED OPENS A DOOR THAT ACQUAINTANCE KEEPS SHUT. A master whose works
    // cannot run has a reason to take on a stranger that a master with a full
    // yard has not, and refusing every unfamiliar face regardless was the last
    // constant standing between a cold oven and the man who would have fetched
    // the wood: 41 refusals in forty days, most of them for no reason but that
    // the two had not spoken before.
    // AND WHAT THE MASTER HAS HEARD ABOUT THE MAN AT HIS DOOR.
    //
    // "The parish takes your coin; the baker simply never employs you again,
    // and that is worse" - crime.ts has said so since it was written, and
    // this is the baker. `disreputeOf` is the master's own suspicion plus
    // whatever he has been told, each piece counted at the credence HE holds
    // it at: a thing he saw shuts the door, a thing at the third remove
    // barely leans on it, and he may be entirely wrong about the man.
    //
    // Need opens what reputation shuts, which is the same rule the line above
    // already lives by. A master whose works cannot run will overlook a great
    // deal; a master with a full yard will not overlook much. Nobody's
    // beliefs are read but the master's own (I-1), and the asker is refused
    // by exactly this rule whether he is a native or a person (I-4).
    //
    // Where the bar sits matters, because this is a gate and not a weight:
    // past it a doubt behaves like a certainty. At 0.55 a thing the master SAW
    // shuts the door (a witnessed skim is 0.80, a witnessed theft leaves a
    // suspicion of 0.9), and one rumour he half credits does not - it takes a
    // second mouth, or a great deal of trust in the first. Being widely
    // believed to have stolen is what costs a man his work; being mentioned
    // once is not.
    const ill = disreputeOf(world.db, asked.id, actor.id);
    const overlook = 0.55 + shortOf * 0.25;

    const willing =
      room &&
      wage >= 1 &&
      asked.coin >= wage * 3 &&
      rel.trust > -0.2 &&
      rel.affection > -0.25 &&
      ill.weight < overlook &&
      (rel.familiarity > 0.1 || asked.standing > 0.55 || shortOf > 0);

    const params = { actor: actor.name, target: asked.name, place: place.name };
    if (!willing) {
      // WHY he would not have you. A refusal with no reason attached is a
      // world in which nothing can be learned from being turned away, and
      // this is the one refusal in the labour market that is about the man
      // rather than about the purse.
      const why = !room
        ? 'no_room'
        : wage < 1 || asked.coin < wage * 3
          ? 'cannot_pay'
          : ill.weight >= overlook
            ? 'ill_repute'
            : rel.trust <= -0.2 || rel.affection <= -0.25
              ? 'bad_blood'
              : 'does_not_know_you';
      const eventId = world.emit(
        { type: 'WorkRefused', placeId: place.id, actorId: actor.id, targetId: asked.id, visibility: 'local', salience, textKey: 'ev.workRefused', textParams: params, payload: { reason: why } },
        causes,
      );
      react(world, actor.id, asked.id, { kind: 'refuse' }, eventId, {
        key: 'mem.refused',
        params: { other: asked.name },
        kind: 'EVENT',
        emotion: -0.4,
      });
      return ok(eventId, 'ev.workRefused', params);
    }

    world.addCoin(asked.id, 0);
    createEmployment(world.db, world.nextId('emp'), asked.id, actor.id, place.id, wage, world.tick);
    publish(world, 'works_for', actor.id, asked.id, 1, place.id);
    const eventId = world.emit(
      {
        type: 'Hired',
        placeId: place.id,
        actorId: asked.id,
        targetId: actor.id,
        visibility: 'public',
        salience: Math.max(salience, 0.4),
        textKey: 'ev.hired',
        textParams: { actor: asked.name, target: actor.name, wage, place: place.name },
      },
      causes,
    );
    react(world, actor.id, asked.id, { kind: 'gift', good: 'coin', qty: 1, selfMade: false, costShare: 0.1 }, eventId);
    return ok(eventId, 'ev.hired', { actor: asked.name, target: actor.name, wage, place: place.name });
  },

  move: ({ world, actor, intent, salience, causes }) => {
    const to = String(intent.params.to);
    const dest = world.place(to);
    if (!dest) return { ok: false, code: 'no_place', reason: 'No such place.' };
    const route = world.pathTo(actor.placeId, to);
    if (!route) return { ok: false, code: 'no_route', reason: `There is no way to ${dest.name} from here.` };
    const phases = route.phases;
    const from = world.place(actor.placeId);
    // `phases` counts only the legs that leave a settlement, so crossing the
    // village is free and going to the next one is not.
    const cost = phases;

    if (cost <= 0) {
      // A short walk: you are simply there, and free.
      world.moveCharacter(actor.id, to);
    } else {
      // A journey occupies the ROAD, not the destination. Arriving instantly
      // and then standing paralysed for three hours was the worst of both
      // models: you had not travelled, you had merely been punished. You set
      // out, you are on the road, and the tick delivers you.
      world.setBusy(actor.id, world.tick + cost, `travel:${to}`);
    }
    const params = { actor: actor.name, from: from ? from.name : '?', to: dest.name };
    return ok(
      world.emit(
        { type: 'Moved', placeId: to, actorId: actor.id, visibility: 'local', salience, textKey: 'ev.moved', textParams: params },
        causes,
      ),
      'ev.moved',
      params,
    );
  },

  wait: ({ world, actor, salience, causes }) => {
    const params = { actor: actor.name };
    return ok(
      world.emit(
        { type: 'Waited', placeId: actor.placeId, actorId: actor.id, visibility: 'private', salience, textKey: 'ev.waited', textParams: params },
        causes,
      ),
      'ev.waited',
      params,
    );
  },

  /**
   * COMFORT FOR COIN (Jan, 2026-08-29: an hour of enforced idleness is a dead
   * game). Only a REST can be hastened - its benefit landed up front and this
   * buys back the remaining time at 2 coin a phase. Work is never bought out:
   * its busy tail IS the production time. The coin lands with the keeper of
   * the roof, or the parish treasury under the open sky.
   */
  hasten: ({ world, actor, salience, causes }) => {
    if (actor.busyWith !== 'rest' || actor.busyUntilTick <= world.tick) {
      return { ok: false, code: 'nothing_to_hasten', reason: 'Nothing worth paying to shorten.' };
    }
    const phases = Math.max(1, actor.busyUntilTick - world.tick);
    const price = phases * 2;
    if (actor.coin < price) return { ok: false, code: 'no_coin', reason: `Comfort costs ${price} coin.` };
    const place = world.place(actor.placeId);
    world.addCoin(actor.id, -price);
    if (place?.ownerId && place.ownerId !== actor.id) world.addCoin(place.ownerId, price);
    else run(world.db, 'UPDATE world SET treasury = treasury + ? WHERE id = 1', price);
    world.setBusy(actor.id, world.tick, null);
    const params = { actor: actor.name, coin: price };
    return ok(
      world.emit(
        { type: 'Hastened', placeId: actor.placeId, actorId: actor.id, visibility: 'private', salience, textKey: 'ev.hastened', textParams: params },
        causes,
      ),
      'ev.hastened', params,
    );
  },

  rest: ({ world, actor, salience, causes }) => {
    const needs = { ...actor.needs };
    needs.safety = clamp01((needs.safety ?? 0) - 0.15);
    world.saveNeeds(actor.id, needs);
    // REST REPAIRS THE BODY, not just the nerves. Condition feeds work output
    // and the fight ladder, and until now nothing in the world ever raised
    // it - a phase of rest is worth 8 points, a night's rest 12, capped at
    // 100. (Jan asked what resting is FOR; now it is for something.)
    const night = world.time().phase === 'night';
    run(
      world.db,
      // Condition lives on 0..1 (the first version wrote +8 on that scale,
      // which would have been a full miracle cure per nap).
      'UPDATE characters SET condition = MIN(1, COALESCE(condition, 0.5) + ?) WHERE id = ?',
      night ? 0.12 : 0.08, actor.id,
    );
    const params = { actor: actor.name };
    return ok(
      world.emit(
        { type: 'Rested', placeId: actor.placeId, actorId: actor.id, visibility: 'private', salience, textKey: 'ev.rested', textParams: params },
        causes,
      ),
      'ev.rested',
      params,
    );
  },

  eat: ({ world, actor, intent, salience, causes }) => {
    // WHAT A PERSON CAN EAT IS ASKED, NEVER LISTED HERE.
    //
    // This carried its own order - bread, meat, GRAIN - while `wages.ts` said
    // grain is not food and the client offered bread, meat and ale. Three
    // lists, three answers, and a player was shown a meal the world then
    // refused. `canEat` is the one place that knows.
    const preferred = intent.params.good ? (String(intent.params.good) as Good) : null;
    const order: Good[] = (preferred ? [preferred, ...EDIBLE] : EDIBLE).filter((g) => canEat(g));
    // HALF A LOAF IS A MEAL, and the world used to say it was nothing at all.
    //
    // Almost nothing in a bag stays a whole number: a toll takes 0.45 of a
    // shift, damp takes a twentieth of a heap every morning, a wage in kind is
    // paid in whatever the reference divides into. So people ended up holding
    // 0.6 of a loaf and starved beside it, because eating asked for a whole
    // one. You eat what is there, and it feeds you as far as it goes.
    const found = order.find((g) => world.stock(actor.id, g) >= CRUMB);
    if (!found) return { ok: false, code: 'no_food', reason: `${actor.name} has nothing to eat.` };
    const portion = Math.min(1, Math.round(world.stock(actor.id, found) * 100) / 100);
    world.addStock(actor.id, found, -portion);
    // A meal puts days back, whoever the bread belonged to - and quiets the
    // hunger the mind acts on, which is the same act and must stay one call.
    const gained = nourish(world, actor, found, portion);
    // Ale is food AND courage. The drinks table is what turns a tavern
    // evening into a tavern brawl - and a bad defence an hour later.
    if (found === 'ale') drank(world.db, actor.id, world.tick);
    const params = { actor: actor.name, good: `good.${found}`, days: gained };
    return ok(
      world.emit(
        { type: 'Ate', placeId: actor.placeId, actorId: actor.id, visibility: 'private', salience, textKey: 'ev.ate', textParams: params, payload: { good: found } },
        causes,
      ),
      'ev.ate',
      params,
    );
  },

  gather: ({ world, actor, salience, causes }) => {
    const place = world.place(actor.placeId);
    if (!place) return { ok: false, code: 'no_place', reason: 'Nowhere.' };
    const yields = gatherableOf(world, place.kind);
    if (!yields) return { ok: false, code: 'nothing_here', reason: `Nothing to gather at ${place.name}.` };
    // WHAT IS PICKED HAS TO COME FROM SOMEWHERE.
    //
    // `work` has drawn on a place's standing crop since the day finite land was
    // built; `gather` never did, so the same wood could be worked out of the
    // Woods and then picked out of them for ever afterwards. The park is an
    // infinite flower press for the same reason. A place with no pool is
    // unbounded exactly as before - that is what `yield_cap` of nought means -
    // but where there IS a pool, picking and working now empty the same one.
    const bounded = place.yieldCap > 0;
    if (bounded && place.yieldPool < 1) {
      return {
        ok: false,
        code: 'land_spent',
        reason: `${place.name} has been picked over; there is nothing more to take today.`,
      };
    }
    const qty = takeFromLand(world, place, yields.qty, bounded);
    if (qty <= 0) return { ok: false, code: 'land_spent', reason: `Nothing left at ${place.name}.` };
    world.addStock(actor.id, yields.good, qty);
    // Provenance matters: this was picked, not bought.
    world.addSelfMade(actor.id, yields.good, qty);
    const params = { actor: actor.name, qty, good: `good.${yields.good}`, place: place.name };
    return ok(
      world.emit(
        { type: 'Gathered', placeId: place.id, actorId: actor.id, visibility: 'local', salience, textKey: 'ev.gathered', textParams: params, payload: { good: yields.good, qty } },
        causes,
      ),
      'ev.gathered',
      params,
    );
  },

  work: ({ world, actor, salience, causes }) => {
    const place = world.place(actor.placeId);
    if (!place) return { ok: false, code: 'no_place', reason: 'Nowhere.' };
    const source = place.ownerId ?? actor.id;

    // A BUILDING NEEDS PEOPLE, and a person needs to have been asked.
    //
    // Somebody else's mill is not a public amenity you can walk into and work.
    // Either the place is nobody's, or it is yours, or you are on the books.
    // This single refusal is what makes `hire` worth anything at all: without
    // it, the whole village can help itself to every facility and an owner has
    // no reason ever to pay a wage.
    // PARISH WORK.
    //
    // When the village has commissioned work here, a shift is building work
    // paid out of the common purse - and it is open to anybody, because the
    // parish commissioned it, not the owner. This is the return leg of the
    // money: dues went in, and they come back out as wages to whoever turns up.
    const commission = one<{
      id: string; fund: number; labour_need: number; labour_done: number;
      wage: number; materials: string; target_level: number;
    }>(
      world.db,
      'SELECT * FROM commissions WHERE place_id = ? AND closed_tick IS NULL',
      place.id,
    );
    if (commission && commission.fund >= commission.wage) {
      run(
        world.db,
        'UPDATE commissions SET fund = fund - ?, labour_done = labour_done + 1 WHERE id = ?',
        commission.wage, commission.id,
      );
      world.addCoin(actor.id, commission.wage);
      const done = commission.labour_done + 1;
      const params = { actor: actor.name, place: place.name, coin: commission.wage };
      const eventId = world.emit(
        {
          type: 'WorkedPublic',
          placeId: place.id,
          actorId: actor.id,
          visibility: 'local',
          salience,
          textKey: 'ev.workedPublic',
          textParams: params,
          payload: { commission: commission.id, done, need: commission.labour_need },
        },
        causes,
      );
      if (done >= commission.labour_need) finishCommission(world, commission.id, place, eventId);
      return ok(eventId, 'ev.workedPublic', params);
    }

    // PARISH WORK IS NOT PRODUCTION, AND IT MUST NOT BE GATED ON A RECIPE.
    //
    // The recipe test used to stand above the commission block, so a shift on
    // a chapel, a square or a granary - none of which manufacture anything -
    // was refused before the commission was ever looked at. The one mechanism
    // in the world that puts tax money back into ordinary purses could not
    // fire at the sort of building it exists to improve: 423 refusals in forty
    // days, every one of them a labourer who walked to the chapel to be told
    // there was no work at the chapel while the parish held a fund to pay him.
    const recipe = recipeOf(world, place.kind);
    if (!recipe) return { ok: false, code: 'no_work', reason: `No work at ${place.name}.` };

    const employment = employmentOf(world.db, actor.id);
    const hired = Boolean(employment && employment.placeId === place.id);

    // AN ERRAND IS WORK YOU WERE PAID FOR.
    //
    // A baker hires a carrier because her oven wants water. He walks to the
    // well, puts in a shift, and - until this existed - kept the water, because
    // the well is not the place he was hired at. He then had three buckets and
    // no use for them, she still had none, and the bread chain that everything
    // else depends on stayed dead while both of them were doing exactly what
    // they had agreed.
    //
    // What a wage buys is the OUTPUT, wherever the work happens. If his
    // master's workshop is short of the very thing this ground gives, the shift
    // is the master's and so is what comes out of it.
    const onErrand = (() => {
      if (!employment || employment.placeId === place.id) return null;
      const shop = world.place(employment.placeId);
      const recipe = shop ? recipeOf(world, shop.kind) : null;
      const here = recipeOf(world, place.kind);
      if (!shop || !recipe || !here) return null;
      const wanted = Object.keys(recipe.inputs).filter((g) => Object.keys(here.outputs).includes(g));
      if (wanted.length === 0) return null;
      const short = wanted.some(
        (g) => world.stock(employment.employerId, g as Good) < (recipe.inputs[g as Good] ?? 0),
      );
      return short ? employment : null;
    })();
    // An arrangement is with a person ABOUT a building. If the building has
    // changed hands - a seizure, a sale - the old master cannot go on taking
    // the output of a mill that is no longer his, so the job simply ends. The
    // new owner is free to take the same people on, which is how a takeover
    // turns into a conversation rather than a silent transfer of hands.
    if (hired && employment && employment.employerId !== place.ownerId) {
      endEmployment(world.db, employment.id, world.tick);
      const master = world.character(employment.employerId);
      return {
        ok: false,
        code: 'employer_lost_place',
        reason: `${place.name} no longer belongs to ${master ? master.name : 'them'}; the arrangement ends here.`,
      };
    }
    // Land is worked for a share, not for a wage. Gating every kind of work
    // behind a contract closed the one door a hungry person had - they could no
    // longer put in a shift on somebody's field for a portion of what they
    // lifted - and the village starved inside a fortnight: 313 people asked for
    // work, 308 were turned away because no owner had the coin for a wage, and
    // 29 died. A workshop is somebody's livelihood and needs their consent. A
    // field has always been gleaned.
    const COMMON_LAND = new Set(['farm', 'forest', 'mine']);

    // THE CUSTOM MILL.
    //
    // The oldest arrangement in the world, and the one structural change the
    // chain audit named as most likely to make bread self-sustaining: BRING
    // YOUR OWN GRAIN AND THE MILLER GRINDS IT FOR A SHARE. You need nobody's
    // employment and nobody's coin - you need the inputs in your own bag, and
    // the owner takes his toll out of what comes off the wheel.
    //
    // Without this, one baker's two work-slots were the whole village's
    // processing capacity (0.15 shifts a day for 34 mouths), and everything
    // downstream of her oven starved. With it, every hungry villager carrying
    // grain is a mill customer, and every one carrying flour, wood and water
    // can bake - the chain stops having a single point of failure.
    const WORKSHOPS = new Set(['mill', 'bakery', 'smithy', 'tavern', 'cafe']);
    const customerCan =
      place.ownerId && place.ownerId !== actor.id && !hired && WORKSHOPS.has(place.kind) &&
      recipe && Object.entries(recipe.inputs).every(
        ([g, q]) => world.stock(actor.id, g as Good) >= (q as number) * inputMultiplier(place.level),
      );
    const asCustomer = Boolean(customerCan);

    if (place.ownerId && place.ownerId !== actor.id && !hired && !COMMON_LAND.has(place.kind) && !asCustomer) {
      const owner = world.character(place.ownerId);
      return {
        ok: false,
        code: 'not_hired',
        reason: `${place.name} belongs to ${owner ? owner.name : 'somebody else'}; nobody has taken ${actor.name} on there.`,
      };
    }

    if (asCustomer && place.ownerId) {
      // Inputs out of the customer's own bag; outputs back to them, less the
      // owner's toll in kind. No coin moves, nothing is minted - the miller is
      // paid in flour, which is how millers were always paid.
      const waste2 = inputMultiplier(place.level);
      for (const [g, q] of Object.entries(recipe.inputs)) {
        world.addStock(actor.id, g as Good, -(q as number) * waste2);
      }
      const produced2: string[] = [];
      const tollShare = clamp01(place.toll || 0.15);
      for (const [g, q0] of Object.entries(recipe.outputs)) {
        const q = (q0 as number) * outputMultiplier(place.level) *
          outputMultiplierFor(skillAt(world.db, actor.id, tradeOf(place.kind)), tradeOf(place.kind)) *
          // A sprained wrist mills less grain. Injuries reach the economy here.
          (1 - injuryWorkPenalty(world.db, actor.id));
        const ownerCut = Math.round(q * tollShare * 10) / 10;
        const mine = Math.round((q - ownerCut) * 10) / 10;
        world.addStock(place.ownerId, g as Good, ownerCut);
        world.addStock(actor.id, g as Good, mine);
        world.addSelfMade(actor.id, g as Good, mine);
        produced2.push(`${mine} ${g}`);
      }
      workedAt(world.db, actor.id, tradeOf(place.kind), place.ownerId, world.tick);
      workedAShift(world.db, actor, world.tick);
      const owner = world.character(place.ownerId);
      const params = {
        actor: actor.name, place: place.name, output: produced2.join(', '),
        owner: owner ? owner.name : '',
      };
      return ok(
        world.emit(
          { type: 'Worked', placeId: place.id, actorId: actor.id, visibility: 'local', salience, textKey: 'ev.customWork', textParams: params, payload: { custom: true, toll: tollShare } },
          causes,
        ),
        'ev.customWork',
        params,
      );
    }

    // THERE IS ONLY SO MUCH ROOM.
    //
    // `work_slots` has been in the schema since the beginning and hiring
    // respected it, but the act of working never did - so a field converted
    // labour into grain without any limit at all, and thirty people could all
    // put in a shift on the same two acres in the same morning. The glut that
    // followed was held back only by a toll and a damper in utility scoring,
    // which is tuning standing in for physics.
    //
    // A place has room for a certain number of hands at once. That is a fact
    // about the world, so it belongs here, where it cannot be tuned away.
    const slots = Math.max(0, place.workSlots);
    if (slots === 0) return { ok: false, code: 'no_work', reason: `There is no work to be had at ${place.name}.` };
    const working = one<{ n: number }>(
      world.db,
      `SELECT COUNT(*) AS n FROM events
        WHERE type = 'Worked' AND place_id = ? AND tick = ? AND actor_id != ?`,
      place.id, world.tick, actor.id,
    );
    if ((working?.n ?? 0) >= slots) {
      return {
        ok: false,
        code: 'no_room',
        reason: `${place.name} has room for ${slots} at a time, and they are taken.`,
      };
    }

    // WHAT THE GROUND WILL GIVE.
    //
    // A recipe with no inputs is extraction, not manufacture: the field, the
    // wood, the seam. It draws on a standing crop that regrows overnight, so a
    // village can be short of grain in a way no amount of willing hands can
    // fix. Everything downstream - hoarding, price, theft, who eats - only
    // means anything because this number can run out.
    const extracting = Object.keys(recipe.inputs).length === 0 && place.yieldCap > 0;
    if (extracting && place.yieldPool < 1) {
      return {
        ok: false,
        code: 'land_spent',
        reason: `${place.name} has been picked over; there is nothing more to take today.`,
      };
    }

    // A better workshop wastes less of what goes into it. This is the half of
    // improving a building that was missing, and without it raising a level
    // made the bottleneck worse rather than better.
    const waste = inputMultiplier(place.level);
    const needs = Object.entries(recipe.inputs).map(
      ([g, q]) => [g, Math.round(q * waste * 100) / 100] as [string, number],
    );
    for (const [g, q] of needs) {
      if (world.stock(source, g as Good) < q) {
        return { ok: false, code: 'no_input', reason: `${place.name} lacks ${g}.` };
      }
    }
    for (const [g, q] of needs) world.addStock(source, g as Good, -q);
    const produced: string[] = [];
    let skimmedTotal = 0;

    if (onErrand) {
      // The shift is his master's, and so is what came of it. He is paid for
      // the walk in the usual way, at wage time.
      for (const [g, q0] of Object.entries(recipe.outputs)) {
        const q = takeFromLand(world, place, q0 * outputMultiplier(place.level), extracting);
        if (q <= 0) continue;
        world.addStock(onErrand.employerId, g as Good, q);
        produced.push(`${Math.round(q * 10) / 10} ${g}`);
      }
      workedAShift(world.db, actor, world.tick);
      const master = world.character(onErrand.employerId);
      const params = {
        actor: actor.name,
        place: place.name,
        output: produced.join(', '),
        employer: master ? master.name : '',
      };
      return ok(
        world.emit(
          { type: 'Worked', placeId: place.id, actorId: actor.id, visibility: 'local', salience, textKey: 'ev.fetchedFor', textParams: params, payload: { errand: true, employment: onErrand.id } },
          causes,
        ),
        'ev.fetchedFor',
        params,
      );
    }

    if (hired && employment) {
      // A HIRED SHIFT. The output is the employer's - that is what a wage buys.
      // How much of it there is depends on how the worker feels about them, and
      // some of it may never reach the store at all.
      const l = loyalty(world.db, actor.id, employment.employerId);
      const effort = effortMultiplier(l);
      const skims = world.rng.chance(skimChance(l, employment.unpaidDays));
      for (const [g, q0] of Object.entries(recipe.outputs)) {
        const q = takeFromLand(world, place, q0 * outputMultiplier(place.level), extracting);
        const made = Math.round(q * effort * 10) / 10;
        // A quarter of the shift, rounded to something you could carry out
        // under a coat. Skimming a tenth of a loaf is not a story.
        const skim = skims ? Math.max(1, Math.round(made * 0.25)) : 0;
        const delivered = Math.max(0, Math.round((made - skim) * 10) / 10);
        world.addStock(employment.employerId, g as Good, delivered);
        if (skim > 0) {
          // Taken, not made: no self_made provenance, and no word to anyone.
          world.addStock(actor.id, g as Good, skim);
          skimmedTotal += skim;
        }
        // What the employer sees is what landed in the store. They have no
        // idea what the shift "should" have produced, so a thief and a
        // sulker look exactly alike from the office - which is the point.
        produced.push(`${delivered} ${g}`);
      }
      // Paid for the shift, at the going rate for this trade, out of the
      // master's own purse. A wage used to be a number the employer typed and
      // settled once a day whether or not anybody worked; now the money moves
      // when the work is done, and what it is worth depends on what the work
      // IS - a day at the forge is not a day in a field.
      const due = customaryWage(place.kind) + tipsFor(place.kind, world.charactersAt(place.id).length - 1);
      const master = world.character(employment.employerId);
      if (master && master.coin >= due) {
        world.addCoin(employment.employerId, -due);
        world.addCoin(actor.id, due);
        world.emit({
          type: 'WagesPaid',
          placeId: place.id,
          actorId: employment.employerId,
          targetId: actor.id,
          visibility: 'local',
          salience: 0.12,
          textKey: 'ev.wagesPaid',
          textParams: { actor: master.name, target: actor.name, coin: due },
        });
      } else if (master) {
        // A WAGE IN KIND, OUT OF THE VERY THING THAT WAS JUST LIFTED.
        //
        // Two landowners ended a run holding 347 of the village's 375 sacks
        // while twenty people starved to death around them. They take a toll
        // on every gleaned shift, they never sell, and when their purse is
        // empty they cannot pay a wage either - so a man works their field all
        // day, hands over everything he lifted, and goes home with a grievance
        // and nothing to eat. The grain and the hunger were in the same field
        // all afternoon and the world had no way to let them meet.
        //
        // This is the older bargain and it is the obvious one: if the master
        // cannot find the coin, he pays out of the heap. Valued at the
        // reference and not at his own asking price, so a hungry man is not
        // charged famine rates for his own morning's work; and only out of
        // what this shift actually made, so nothing is conjured.
        let settled = 0;
        for (const g of Object.keys(recipe.outputs) as Good[]) {
          if (settled >= due) break;
          const rate = REFERENCE_PRICE[g] ?? 0;
          if (rate <= 0) continue;
          const want = Math.floor((due - settled) / rate);
          const canGive = Math.min(want, Math.floor(world.stock(master.id, g)));
          if (canGive < 1) continue;
          world.addStock(master.id, g, -canGive);
          world.addStock(actor.id, g, canGive);
          settled += canGive * rate;
        }
        if (settled > 0) {
          world.emit({
            type: 'WagesPaid',
            placeId: place.id,
            actorId: employment.employerId,
            targetId: actor.id,
            visibility: 'local',
            salience: 0.2,
            textKey: 'ev.wagesInKind',
            textParams: { actor: master.name, target: actor.name, coin: Math.round(settled * 10) / 10 },
            payload: { inKind: true, worth: settled },
          });
        }
        // Whatever the heap did not cover is still owed, and still remembered.
        // This is where the unpaid-wages spiral starts.
        if (settled < due - 0.5) {
          run(world.db, 'UPDATE employment SET unpaid_days = unpaid_days + 1 WHERE id = ?', employment.id);
          world.emit({
            type: 'WagesMissed',
            placeId: place.id,
            actorId: employment.employerId,
            targetId: actor.id,
            visibility: 'local',
            salience: 0.45,
            textKey: 'ev.wagesMissed',
            textParams: { actor: master.name, target: actor.name, coin: Math.round((due - settled) * 10) / 10 },
          });
        }
      }

      if (skimmedTotal > 0) {
        recordSkim(world.db, employment.id, skimmedTotal);
        // Taking a share of what you produced for somebody else is a thing that
        // happens in a room, and rooms have people in them. Without this the
        // skim was free money with no risk attached, which is not a temptation,
        // it is a subsidy. A third of the time somebody notices.
        publish(
          world,
          'skimmed',
          actor.id,
          place.id,
          1,
          place.id,
          [actor.id],
          0.34,
        );
      }
    } else {
      for (const [g, q0] of Object.entries(recipe.outputs)) {
        // A better building turns the same shift into more goods - the whole
        // point of taxing and improving.
        const q = takeFromLand(
          world,
          // A reaper of ten years genuinely reaps faster than a boy. This is a
          // fact about him, not an opinion anybody holds - which is what keeps
          // a better wage out of inflation: it is paid out of more grain.
          place,
          q0 * outputMultiplier(place.level) * outputMultiplierFor(skillAt(world.db, actor.id, tradeOf(place.kind)), tradeOf(place.kind)) *
            (1 - injuryWorkPenalty(world.db, actor.id)),
          extracting,
        );
        const toll = place.ownerId && place.ownerId !== actor.id ? clamp01(place.toll) : 0;
        const ownerCut = q * toll;
        const workerCut = q - ownerCut;
        if (place.ownerId && ownerCut > 0) world.addStock(place.ownerId, g as Good, ownerCut);
        world.addStock(actor.id, g as Good, workerCut);
        world.addSelfMade(actor.id, g as Good, workerCut);
        produced.push(`${Math.round(workerCut * 10) / 10} ${g}`);
      }
    }
    // EVERY SHIFT TEACHES, AND WHOEVER PAID FOR IT LEARNS SOMETHING TOO.
    //
    // The skill goes into the man - he keeps it wherever he goes. What the
    // master gains is not a claim on it but KNOWLEDGE of it, and that is the
    // asymmetry that makes staying worth money: a stranger has to pay a
    // stranger's wage because he has never watched you work.
    workedAt(
      world.db,
      actor.id,
      tradeOf(place.kind),
      hired && employment ? employment.employerId : place.ownerId,
      world.tick,
    );

    // Real work builds the body that does it.
    workedAShift(world.db, actor, world.tick);

    // Working alongside someone builds familiarity, slowly.
    for (const other of world.charactersAt(place.id)) {
      if (other.id === actor.id) continue;
      const rel = getRelationship(world.db, other.id, actor.id);
      applyFeeling(
        world.db,
        other.id,
        actor.id,
        feelingDelta({ kind: 'sharedWork' }, other, rel),
        null,
        world.tick,
      );
    }
    const employer = hired && employment ? world.character(employment.employerId) : null;
    const key = employer ? 'ev.workedFor' : 'ev.worked';
    const params = {
      actor: actor.name,
      place: place.name,
      output: produced.join(', '),
      employer: employer ? employer.name : '',
    };
    return ok(
      world.emit(
        {
          type: 'Worked',
          placeId: place.id,
          actorId: actor.id,
          targetId: employer ? employer.id : null,
          visibility: 'local',
          salience,
          textKey: key,
          textParams: params,
          // `skimmed` is world truth for the observer and the chronicle. It is
          // never rendered into the line anybody in the village reads.
          payload: { outputs: recipe.outputs, employment: employment ? employment.id : null, skimmed: skimmedTotal },
        },
        causes,
      ),
      key,
      params,
    );
  },

  // --- the herd ------------------------------------------------------------
  //
  // A BEAST IS A STANDING DEMAND FOR WATER.
  //
  // Everything else in this world consumes an input because somebody chose to
  // produce something. The herd drinks whether or not anybody wants anything,
  // every day, in every season - which makes it the first constant demand for
  // carried water the village has ever had, and therefore the first reason a
  // man with no land can reliably sell a day of his back.
  tend: ({ world, actor, salience, causes }) => {
    const place = world.place(actor.placeId);
    if (!place || place.kind !== 'pasture') {
      return { ok: false, code: 'no_work', reason: 'No herd here.' };
    }
    const cost = tendingCost(world.db, place.id, world.tick);
    if (cost.head === 0) return { ok: false, code: 'no_work', reason: 'Nothing to tend.' };

    // Whoever pays for the shift supplies the water: the owner if this is hired
    // work, otherwise the person doing it.
    const employment = employmentOf(world.db, actor.id);
    const store = employment && employment.placeId === place.id ? employment.employerId : actor.id;

    const water = world.stock(store, 'water');
    const fodder = world.stock(store, 'grain');
    if (water < cost.water) {
      return { ok: false, code: 'no_water', reason: `The herd wants ${cost.water} water and there is ${Math.floor(water)}.` };
    }
    if (cost.fodder > 0 && fodder < cost.fodder) {
      return { ok: false, code: 'no_fodder', reason: 'Nothing to feed them on, and no grass.' };
    }
    world.addStock(store, 'water', -cost.water);
    if (cost.fodder > 0) world.addStock(store, 'grain', -cost.fodder);
    tended(world.db, place.id, world.tick, true);
    workedAShift(world.db, actor, world.tick);

    // A HIRED SHIFT IS PAID FOR WHEN IT IS DONE, HERE AS ANYWHERE.
    //
    // Without this a herdsman waters somebody else's beasts out of his own
    // bucket and is paid at some future settlement he may not live to see,
    // which is precisely the wage the hungry man is supposed to be able to
    // count on. The coin comes out of the master's purse or it does not come.
    let paidCoin = 0;
    if (employment && employment.placeId === place.id) {
      const due = customaryWage(place.kind);
      const master = world.character(employment.employerId);
      if (master && master.coin >= due) {
        world.addCoin(employment.employerId, -due);
        world.addCoin(actor.id, due);
        paidCoin = due;
        world.emit({
          type: 'WagesPaid',
          placeId: place.id,
          actorId: employment.employerId,
          targetId: actor.id,
          visibility: 'local',
          salience: 0.12,
          textKey: 'ev.wagesPaid',
          textParams: { actor: master.name, target: actor.name, coin: due },
        });
      } else if (master) {
        run(world.db, 'UPDATE employment SET unpaid_days = unpaid_days + 1 WHERE id = ?', employment.id);
        world.emit({
          type: 'WagesMissed',
          placeId: place.id,
          actorId: employment.employerId,
          targetId: actor.id,
          visibility: 'local',
          salience: 0.45,
          textKey: 'ev.wagesMissed',
          textParams: { actor: master.name, target: actor.name, coin: due },
        });
      }
    }

    const params = { actor: actor.name, head: cost.head, place: place.name, coin: paidCoin };
    return ok(
      world.emit({ type: 'Tended', placeId: place.id, actorId: actor.id, visibility: 'local',
        salience, textKey: 'ev.tended', textParams: params, payload: { ...cost, coin: paidCoin } }, causes),
      'ev.tended', params,
    );
  },

  slaughter: ({ world, actor, intent, salience, causes }) => {
    const id = String(intent.params.beast ?? '');
    const beast = herdAt(world.db, actor.placeId).find((b) => b.id === id);
    if (!beast) return { ok: false, code: 'no_target', reason: 'No such beast here.' };
    if (beast.ownerId !== actor.id) {
      // Killing somebody else's animal is not slaughter, it is theft of the most
      // valuable thing they own. Route it through `steal` rather than allowing it.
      return { ok: false, code: 'not_yours', reason: 'That beast is not yours.' };
    }
    const portions = slaughterBeast(world.db, beast.id, world.tick);
    if (portions <= 0) return { ok: false, code: 'nothing', reason: 'There is nothing on it.' };
    world.addStock(actor.id, 'meat', portions);
    world.addSelfMade(actor.id, 'meat', portions);

    const params = { actor: actor.name, portions };
    return ok(
      world.emit({ type: 'Slaughtered', placeId: actor.placeId, actorId: actor.id,
        visibility: 'public', salience: Math.max(salience, 0.7),
        textKey: 'ev.slaughtered', textParams: params, payload: { portions } }, causes),
      'ev.slaughtered', params,
    );
  },

  buy: ({ world, actor, intent, salience, causes }) => {
    const good = String(intent.params.good) as Good;
    const qty = Math.max(1, Math.round(num(intent.params.qty, 1)));
    const place = world.place(actor.placeId);
    if (!place) return { ok: false, code: 'no_place', reason: 'Nowhere.' };
    const unit = world.price(place.id, good);
    if (unit === null) return { ok: false, code: 'not_sold', reason: `${good} is not sold at ${place.name}.` };
    // A counter with nobody behind it is not a shop. Treating an ownerless
    // place as having infinite stock and a bottomless purse turned the woods
    // into a mint: twelve sales conjured fifteen coin out of nothing. Somebody
    // has to actually own the goods and actually hold the money.
    const sellerId = place.ownerId;
    if (!sellerId) return { ok: false, code: 'no_trader', reason: `Nobody trades at ${place.name}.` };
    const available = world.stock(sellerId, good);
    if (available < qty) {
      return { ok: false, code: 'no_stock', reason: `${place.name} has only ${Math.floor(available)} ${good}.` };
    }
    const cost = unit * qty;
    if (actor.coin < cost) return { ok: false, code: 'no_coin', reason: `Not enough coin (${Math.round(cost)}).` };
    world.addCoin(actor.id, -cost);
    if (sellerId) {
      world.addCoin(sellerId, cost);
      world.addStock(sellerId, good, -qty);
    }
    world.addStock(actor.id, good, qty);
    const params = { actor: actor.name, qty, good: `good.${good}`, cost: Math.round(cost), place: place.name };
    return ok(
      world.emit(
        { type: 'Bought', placeId: place.id, actorId: actor.id, targetId: sellerId, visibility: 'local', salience, textKey: 'ev.bought', textParams: params, payload: { good, qty, unit, cost } },
        causes,
      ),
      'ev.bought',
      params,
    );
  },

  sell: ({ world, actor, intent, salience, causes }) => {
    const good = String(intent.params.good) as Good;
    const qty = Math.max(1, Math.round(num(intent.params.qty, 1)));
    const place = world.place(actor.placeId);
    if (!place) return { ok: false, code: 'no_place', reason: 'Nowhere.' };
    const unit = world.price(place.id, good);
    if (unit === null) return { ok: false, code: 'not_bought', reason: `${good} is not bought at ${place.name}.` };
    if (world.stock(actor.id, good) < qty) return { ok: false, code: 'no_stock', reason: `Not enough ${good}.` };
    const buyerId = place.ownerId;
    if (!buyerId) return { ok: false, code: 'no_trader', reason: `Nobody buys at ${place.name}.` };
    const gain = unit * qty * 0.85;
    const buyer = world.character(buyerId);
    if (!buyer) return { ok: false, code: 'no_trader', reason: `Nobody buys at ${place.name}.` };
    // The buyer pays out of their own purse or not at all. This is the whole
    // difference between a market and a money printer.
    if (buyer.coin < gain) return { ok: false, code: 'buyer_broke', reason: `${place.name} cannot pay that.` };
    world.addStock(actor.id, good, -qty);
    world.addCoin(actor.id, gain);
    if (buyerId) {
      world.addCoin(buyerId, -gain);
      world.addStock(buyerId, good, qty);
    }
    const params = { actor: actor.name, qty, good: `good.${good}`, gain: Math.round(gain), place: place.name };
    return ok(
      world.emit(
        { type: 'Sold', placeId: place.id, actorId: actor.id, targetId: buyerId, visibility: 'local', salience, textKey: 'ev.sold', textParams: params, payload: { good, qty, gain } },
        causes,
      ),
      'ev.sold',
      params,
    );
  },

  // --- employment ----------------------------------------------------------
  //
  // Hiring is not a purchase of labour units. The other person decides, using
  // what they already feel about you (`willAcceptOffer`), and a refusal is a
  // real event that both of you remember.
  hire: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    if (to.id === actor.id) return { ok: false, code: 'self', reason: 'One cannot take oneself on.' };
    const place = world.place(actor.placeId);
    if (!place) return { ok: false, code: 'no_place', reason: 'Nowhere.' };
    // You hire FOR A FACILITY, and the facility is the one you are standing in.
    // An employer who is not on the premises is a landlord, not a master.
    //
    // A HERD IS PROPERTY WITHOUT A BUILDING.
    //
    // The common belongs to nobody and the beasts standing on it belong to
    // somebody, and a herdsman has always been hired by the second rather than
    // the first. Without this the one job in the village with a standing daily
    // demand for carried water could never be offered to anyone: the beasts'
    // owner would have to water them himself for ever, and Jan's loop - the
    // hungry man who carries water so he can buy bread - had no employer in it.
    const ownsHerdHere = herdAt(world.db, place.id).some((b) => b.ownerId === actor.id);
    if (place.ownerId !== actor.id && !ownsHerdHere) {
      return {
        ok: false,
        code: 'not_owner',
        reason: `${place.name} is not ${actor.name}'s to hire for. Stand in a place you own.`,
      };
    }
    const wage = Math.max(1, Math.round(num(intent.params.wage, 0)));
    // CAN HE PAY? THE PURSE IS NOT THE ONLY ANSWER.
    //
    // `work` settles a shift out of the heap when the purse will not cover it,
    // so refusing the arrangement on the coin alone turned away the one master
    // in the village who genuinely had something to pay with: a landowner with
    // three hundred sacks and four coin, at harvest, refused twenty times for
    // want of money nobody in the bargain actually needed.
    // ANYTHING HE HOLDS, not only what this building happens to make.
    //
    // Reading the place's own recipe meant a landowner could pay in grain off
    // his field and NOT in meat off his own beast - so a man sitting on 560
    // portions, 1200 day-meals, a year and a half of eating for the whole
    // village, counted as having nothing to pay anybody with. The village had
    // 495 coin against 1400 coin of goods in one barn: cash was never going to
    // move that heap, and a wage in kind is exactly how it moved in every real
    // village that ever had this problem.
    const inKind = (() => {
      let worth = 0;
      for (const [g, q] of Object.entries(world.inventory(actor.id))) {
        const rate = REFERENCE_PRICE[g] ?? 0;
        if (rate <= 0) continue;
        worth += (q ?? 0) * rate;
      }
      return worth;
    })();
    if (actor.coin < wage && inKind < wage) {
      return { ok: false, code: 'no_coin', reason: `A day's wage of ${wage} is more than ${actor.name} has.` };
    }
    if (isEmployedAt(world.db, to.id, place.id)) {
      return { ok: false, code: 'already_hired', reason: `${to.name} already works at ${place.name}.` };
    }
    // A MAN WITH A TRADE OF HIS OWN IS NOT FOR HIRE.
    //
    // `willAcceptOffer` weighs the wage, the goodwill and the need, and none of
    // those know that the person being offered two coin a day owns the only
    // bakery in the village. So the miller took the baker on as a mill hand on
    // the eighth day, she spent the rest of the run grinding his grain, and the
    // oven she owns went cold for good - which is how a village of thirty-four
    // ends with three loaves in it. A master may be poor, hungry and in debt;
    // he does not stop being a master, and his works is where his hours go.
    const ownWorks = all<{ id: string; kind: string }>(
      world.db, 'SELECT id, kind FROM places WHERE owner_id = ?', to.id,
    ).find((pl) => pl.id !== place.id && Boolean(recipeOf(world, pl.kind as FacilityKind)));
    if (ownWorks) {
      const own = world.place(ownWorks.id);
      return {
        ok: false,
        code: 'has_a_trade',
        reason: `${to.name} keeps ${own ? own.name : 'a works'} and does not hire out.`,
      };
    }
    const room = Math.max(1, place.workSlots) - staffAt(world.db, place.id).length;
    if (room <= 0) return { ok: false, code: 'no_room', reason: `${place.name} has no room for another pair of hands.` };

    const current = employmentOf(world.db, to.id);
    const offer = willAcceptOffer(world.db, to, actor.id, wage, current ? current.wage : null);
    const params = { actor: actor.name, target: to.name, place: place.name, wage };

    if (!offer.accept) {
      // A refusal has to be visible, or the village looks like a place where
      // nobody ever says no - and the employer learns nothing from trying.
      const eventId = world.emit(
        {
          type: 'HireRefused',
          placeId: place.id,
          actorId: actor.id,
          targetId: to.id,
          visibility: 'local',
          salience,
          textKey: 'ev.hireRefused',
          textParams: params,
          payload: { wage, reason: offer.reason },
        },
        causes,
      );
      // The one turned down is the employer, so the feeling moves on their side.
      react(world, actor.id, to.id, { kind: 'refuse' }, eventId, {
        key: 'mem.refused',
        params: { other: to.name },
        kind: 'EVENT',
        emotion: -0.35,
      });
      return ok(eventId, 'ev.hireRefused', params);
    }

    // Poaching: taking a better offer ends the old arrangement on the spot.
    if (current) endEmployment(world.db, current.id, world.tick);
    createEmployment(world.db, world.nextId('emp'), actor.id, to.id, place.id, wage, world.tick);
    // The arrangement is now a fact of the world, and everyone standing here
    // saw it happen. Nobody else will know unless they are told.
    publish(world, 'works_for', to.id, actor.id, 1, actor.placeId);
    const eventId = world.emit(
      {
        type: 'Hired',
        placeId: place.id,
        actorId: actor.id,
        targetId: to.id,
        visibility: 'local',
        salience,
        textKey: 'ev.hired',
        textParams: params,
        payload: { wage, place: place.id, poachedFrom: current ? current.employerId : null },
      },
      causes,
    );
    // Being taken on is read as a material kindness, weighed by what the wage
    // costs the person offering it. A rich man's coin buys less goodwill.
    react(
      world,
      to.id,
      actor.id,
      { kind: 'gift', good: 'coin', qty: 1, selfMade: false, costShare: wage / Math.max(1, actor.coin) },
      eventId,
      { key: 'mem.hired', params: { other: actor.name, place: place.name }, kind: 'RELATIONSHIP', emotion: 0.5 },
    );
    return ok(eventId, 'ev.hired', params);
  },

  dismiss: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const e = staffOf(world.db, actor.id).find((x) => x.employeeId === to.id);
    if (!e) return { ok: false, code: 'not_employed', reason: `${to.name} does not work for ${actor.name}.` };
    const place = world.place(e.placeId);
    endEmployment(world.db, e.id, world.tick);
      // The arrangement is over, and the room knows it.
      publish(world, 'works_for', to.id, actor.id, 0, actor.placeId);
    const params = { actor: actor.name, target: to.name, place: place ? place.name : '?' };
    const eventId = world.emit(
      {
        type: 'Dismissed',
        placeId: e.placeId,
        actorId: actor.id,
        targetId: to.id,
        visibility: 'local',
        salience,
        textKey: 'ev.dismissed',
        textParams: params,
        payload: { employment: e.id, unpaidDays: e.unpaidDays },
      },
      causes,
    );
    // Losing a livelihood is a taking, not a disagreement - and it stings more
    // when there are wages still owed.
    react(world, to.id, actor.id, { kind: 'seized', severity: e.unpaidDays > 0 ? 0.9 : 0.6 }, eventId, {
      key: 'mem.dismissed',
      params: { other: actor.name, place: place ? place.name : '?' },
      kind: 'TRAUMA',
      emotion: -0.7,
    });
    return ok(eventId, 'ev.dismissed', params);
  },

  quit: ({ world, actor, salience, causes }) => {
    const e = employmentOf(world.db, actor.id);
    if (!e) return { ok: false, code: 'not_employed', reason: `${actor.name} works for nobody.` };
    const employer = world.character(e.employerId);
    const place = world.place(e.placeId);
    endEmployment(world.db, e.id, world.tick);
      // The arrangement is over, and the room knows it.
      publish(world, 'works_for', actor.id, e.employerId, 0, actor.placeId);
    const owed = e.unpaidDays > 0;
    const key = owed ? 'ev.quitUnpaid' : 'ev.quit';
    const params = {
      actor: actor.name,
      target: employer ? employer.name : '?',
      place: place ? place.name : '?',
      days: e.unpaidDays,
    };
    const eventId = world.emit(
      {
        type: 'Quit',
        placeId: actor.placeId,
        actorId: actor.id,
        targetId: e.employerId,
        visibility: 'local',
        salience,
        textKey: key,
        textParams: params,
        payload: { employment: e.id, unpaidDays: e.unpaidDays, skimmed: e.skimmed },
      },
      causes,
    );
    // An employer who paid feels let down; one who did not has less ground to
    // stand on, and knows it.
    react(world, e.employerId, actor.id, { kind: owed ? 'refuse' : 'promiseBroken' }, eventId, {
      key: 'mem.walkedOut',
      params: { other: actor.name },
      kind: 'EVENT',
      emotion: -0.4,
    });
    // The grievance belongs to the one who was not paid. This is where unpaid
    // wages finally land as a feeling rather than a counter.
    if (owed) {
      const rel = getRelationship(world.db, actor.id, e.employerId);
      applyFeeling(
        world.db,
        actor.id,
        e.employerId,
        feelingDelta({ kind: 'promiseBroken' }, actor, rel),
        eventId,
        world.tick,
      );
      run(
        world.db,
        `INSERT INTO memories (id, character_id, kind, subject_ids, text_key, text_params, salience, emotion, certainty, source, event_id, created_tick, faded)
         VALUES (?, ?, 'DEBT', ?, 'mem.wagesUnpaid', ?, 0.7, -0.7, 1, 'witnessed', ?, ?, 0)`,
        world.nextId('mem'),
        actor.id,
        j([e.employerId]),
        j({ other: employer ? employer.name : '?', days: e.unpaidDays }),
        eventId,
        world.tick,
      );
    }
    return ok(eventId, key, params);
  },

  pay_wages: ({ world, actor, salience, causes }) => {
    const staff = staffOf(world.db, actor.id);
    if (staff.length === 0) return { ok: false, code: 'no_staff', reason: `Nobody works for ${actor.name}.` };
    const outcomes = settleWages(world.db, world.tick, actor.id);
    if (outcomes.length === 0) return { ok: false, code: 'no_staff', reason: `Nobody works for ${actor.name}.` };

    let lastEventId = '';
    let lastKey = 'ev.wagesPaid';
    let lastParams: Record<string, string | number> = { actor: actor.name };
    for (const o of outcomes) {
      const employee = world.character(o.employment.employeeId);
      if (!employee) continue;
      const key = o.paid ? 'ev.wagesPaid' : 'ev.wagesMissed';
      const params = {
        actor: actor.name,
        target: employee.name,
        coin: Math.round(o.amount),
        days: o.employment.unpaidDays,
      };
      const eventId = world.emit(
        {
          type: o.paid ? 'WagesPaid' : 'WagesMissed',
          placeId: o.employment.placeId,
          actorId: actor.id,
          targetId: employee.id,
          visibility: 'local',
          salience: o.paid ? salience : Math.min(1, salience + 0.2),
          textKey: key,
          textParams: params,
          payload: { employment: o.employment.id, wage: o.amount, paid: o.paid, unpaidDays: o.employment.unpaidDays },
        },
        causes,
      );
      // Wages are the promise the whole arrangement rests on. Keeping it is
      // the cheapest trust in the world; breaking it is the dearest.
      react(world, employee.id, actor.id, { kind: o.paid ? 'promiseKept' : 'promiseBroken' }, eventId,
        o.paid
          ? undefined
          : { key: 'mem.wagesUnpaid', params: { other: actor.name, days: o.employment.unpaidDays }, kind: 'DEBT', emotion: -0.6 },
      );
      lastEventId = eventId;
      lastKey = key;
      lastParams = params;
    }
    if (!lastEventId) return { ok: false, code: 'no_staff', reason: `Nobody works for ${actor.name}.` };
    return ok(lastEventId, lastKey, lastParams);
  },

  gift: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const good = intent.params.good ? (String(intent.params.good) as Good) : null;
    const qty = Math.max(0, Math.round(num(intent.params.qty, 0)));
    const coin = Math.max(0, num(intent.params.coin, 0));
    if (!good && coin <= 0) return { ok: false, code: 'nothing', reason: 'Nothing offered.' };
    if (good && qty > 0 && world.stock(actor.id, good) < qty) {
      return { ok: false, code: 'no_stock', reason: `Not enough ${good}.` };
    }
    if (coin > 0 && actor.coin < coin) return { ok: false, code: 'no_coin', reason: 'Not enough coin.' };

    // Did the giver make or pick this themselves?
    let selfMade = false;
    if (good && qty > 0) {
      const made = world.selfMade(actor.id, good);
      selfMade = made >= qty;
      world.addSelfMade(actor.id, good, -Math.min(made, qty));
      world.addStock(actor.id, good, -qty);
      world.addStock(to.id, good, qty);
    }
    if (coin > 0) {
      world.addCoin(actor.id, -coin);
      world.addCoin(to.id, coin);
    }

    // A HUNGRY PERSON HANDED FOOD EATS IT.
    //
    // `react.giftHungry` has always said so - "takes it quickly and eats" - and
    // it was the only thing that happened: the loaf moved into their bag and
    // nothing else changed. The world was writing a sentence it had not done.
    //
    // The same bargain the fifth day of a beating offers, on kinder terms: what
    // is put in a starving hand goes straight to the mouth. `HUNGRY_ENOUGH` is
    // the threshold that line already uses, so the picture and the fact agree
    // by construction rather than by anyone remembering to keep them level.
    if (good && qty > 0 && canEat(good) && (to.needs.hunger ?? 0) > HUNGRY_ENOUGH) {
      const portion = Math.min(1, world.stock(to.id, good));
      if (portion >= CRUMB) {
        world.addStock(to.id, good, -portion);
        nourish(world, world.character(to.id) ?? to, good, portion);
      }
    }

    // What fraction of everything the giver had did this cost them?
    const giverWealth = Math.max(1, actor.coin + coin);
    const costShare = coin > 0 ? coin / giverWealth : clamp01(qty / 12);

    const whatKey = good ? `good.${good}` : 'coin';
    const params = { actor: actor.name, target: to.name, what: whatKey, qty: qty || coin };
    const eventId = world.emit(
      {
        type: 'Gifted',
        placeId: actor.placeId,
        actorId: actor.id,
        targetId: to.id,
        visibility: 'local',
        salience,
        textKey: 'ev.gaveGift',
        textParams: params,
        payload: { good, qty, coin, selfMade },
      },
      causes,
    );

    react(
      world,
      to.id,
      actor.id,
      { kind: 'gift', good: good ?? 'coin', qty: qty || 1, selfMade, costShare },
      eventId,
      {
        key: good === 'flowers' ? 'mem.giftFlowers' : (to.needs.hunger ?? 0) > 0.5 && good === 'bread' ? 'mem.helpedWhenHungry' : 'mem.gift',
        params: { other: actor.name, what: whatKey },
        kind: good === 'flowers' ? 'AFFECTION' : 'EVENT',
        emotion: 0.55,
      },
    );
    return ok(eventId, 'ev.gaveGift', params);
  },

  give: ({ world, actor, intent, salience, causes }) => {
    // Plain transfer: same mechanics as a gift but read as utility, not courtship.
    return (HANDLERS.gift as Handler)({ world, actor, intent, salience, causes });
  },

  speak: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const register = (String(intent.params.register ?? 'plain') as Register) || 'plain';
    const said = String(intent.params.text ?? '').slice(0, 400);
    const mid = world.nextId('msg');
    run(
      world.db,
      `INSERT INTO messages (id, from_id, to_id, text, register, claim_id, sent_tick, deliver_tick, delivered, spoken)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 0, 1)`,
      mid,
      actor.id,
      to.id,
      said,
      register,
      world.tick,
      world.tick,
    );
    const key = register === 'warm' || register === 'intimate' ? 'ev.spokeWarm' : register === 'rude' ? 'ev.spokeRude' : 'ev.spoke';
    const params = { actor: actor.name, target: to.name };
    const eventId = world.emit(
      { type: 'Spoke', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'local', salience, textKey: key, textParams: params, payload: { message: mid, said, register } },
      causes,
    );
    const firstMeeting = getRelationship(world.db, to.id, actor.id).interactions === 0;
    react(
      world,
      to.id,
      actor.id,
      { kind: 'converse', register },
      eventId,
      firstMeeting
        ? { key: 'mem.metFirstTime', params: { other: actor.name }, kind: 'RELATIONSHIP', emotion: 0.1 }
        : undefined,
    );
    return ok(eventId, key, params);
  },


  // ANSWERING WHAT WAS DONE TO YOU.
  //
  // Every other social verb moves the RECEIVER's feelings: you court somebody
  // and their affection shifts. Nothing moved the actor's own. A reviewer ran
  // two twenty-interaction friendship campaigns and finished with villagers at
  // trust 0.96 toward her and her own trust in them at 0.087, because trust
  // only ever rose from things done FOR you and a player had no verb for
  // receiving. The companion rung needs both sides, so the whole ladder -
  // companion, lover, betrothed, spouse - was closed to human beings.
  //
  // This is the missing half. It is not a stat editor: you are answering a
  // specific thing a specific person did, and how you answer decides both what
  // you come to feel about them and what they make of you.
  respond: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    if (to.id === actor.id) return { ok: false, code: 'no_target', reason: 'You cannot answer yourself.' };

    const stance = String(intent.params.stance ?? 'accept');
    const said = String(intent.params.text ?? '').slice(0, 400);

    // How answering changes what YOU feel about THEM. Warmth costs you nothing
    // and opens you a little; refusing closes you; making light of it is the
    // ambivalent middle, which is why it is worth having.
    const MINE: Record<string, { affection?: number; trust?: number; rivalry?: number; familiarity: number }> = {
      accept:     { affection: 0.16, trust: 0.14, familiarity: 0.06 },
      make_light: { affection: 0.04, trust: 0.02, familiarity: 0.04 },
      refuse:     { affection: -0.12, trust: -0.06, rivalry: 0.1, familiarity: 0.03 },
      ignore:     { affection: -0.04, familiarity: 0.01 },
    };
    // And what they make of being answered that way.
    const THEIRS: Record<string, { affection?: number; trust?: number; rivalry?: number; familiarity: number }> = {
      accept:     { affection: 0.14, trust: 0.1, familiarity: 0.06 },
      make_light: { affection: -0.02, familiarity: 0.04 },
      refuse:     { affection: -0.18, rivalry: 0.2, familiarity: 0.04 },
      ignore:     { affection: -0.1, rivalry: 0.08, familiarity: 0.01 },
    };
    const mine = MINE[stance];
    if (!mine) return { ok: false, code: 'bad_params', reason: 'No such way of answering.' };

    const params = { actor: actor.name, target: to.name, stance: `stance.${stance}` };
    const eventId = world.emit(
      {
        type: 'Responded',
        placeId: actor.placeId,
        actorId: actor.id,
        targetId: to.id,
        visibility: 'local',
        salience,
        textKey: said ? 'ev.respondedSaying' : 'ev.responded',
        textParams: { ...params, text: said },
        payload: { stance },
      },
      causes,
    );

    // The half that was missing: the answerer's own feelings move.
    applyFeeling(world.db, actor.id, to.id, mine, eventId, world.tick, 0);
    // And the ordinary half, so the other person lives with the answer too.
    applyFeeling(world.db, to.id, actor.id, THEIRS[stance], eventId, world.tick, 0);

    // Said aloud, it is also a thing that was said, and reaches them as speech
    // through the same channel every other word in the world travels down.
    if (said) {
      run(
        world.db,
        `INSERT INTO messages (id, from_id, to_id, text, register, claim_id, sent_tick, deliver_tick, delivered, spoken)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 0, 1)`,
        world.nextId('msg'), actor.id, to.id, said,
        stance === 'refuse' ? 'plain' : stance === 'accept' ? 'warm' : 'plain',
        world.tick, world.tick,
      );
    }

    // And you remember answering, because how you treated somebody is part of
    // who you are becoming.
    const emotion = stance === 'accept' ? 0.5 : stance === 'refuse' ? -0.3 : 0.1;
    run(
      world.db,
      `INSERT INTO memories (id, character_id, kind, subject_ids, text_key, text_params, salience, emotion, certainty, source, event_id, created_tick, faded)
       VALUES (?, ?, 'RELATIONSHIP', ?, ?, ?, ?, ?, 1, 'witnessed', ?, ?, 0)`,
      world.nextId('mem'),
      actor.id,
      j([to.id]),
      stance === 'refuse' ? 'mem.turnedThemDown' : 'mem.answeredThem',
      j({ other: to.name }),
      clamp01(0.3 + Math.abs(emotion) * 0.6),
      emotion,
      eventId,
      world.tick,
    );

    return ok(eventId, said ? 'ev.respondedSaying' : 'ev.responded', { ...params, text: said });
  },

  // THE LADDER, AS ONE HANDLER.
  //
  // flirt, court, kiss and intimacy are the same act with a different constant.
  // Everything that decides whether it happens lives in `attemptRung`, and this
  // is deliberate: there was briefly a second ladder here, and it ended its
  // willingness check with a die roll. That meant the same suitor in the same
  // state could ask again an hour later and get a different answer - so asking
  // often enough worked, which is the one thing the constitution says a rung
  // must never allow. `willingness()` is deterministic on state and gets HARDER
  // each time it is refused, so persistence closes the door rather than opening
  // it.
  //
  // The other reason: that gate answered on behalf of humans and external minds
  // too. This one returns `awaiting_consent` and asks them.
  // A MONTH'S KEEP, HANDED OVER.
  //
  // The world will never reach into a man's purse on his behalf. It only
  // remembers that he did not - so this has to be a thing he does, in front of
  // her, with coin that leaves his hand.
  // WHAT THE PARISH DOES WITH WHAT THE DEAD LEFT.
  //
  // A man dies with no wife, no child, no brother. His grain does not stay in
  // his hands - it goes to the common purse - and then a decision has to be
  // made that nothing in this world was making: does it feed people, or is it
  // sold to build something?
  //
  // Both answers are defensible and they are not the same answer in February
  // as in August. Feeding is immediate and gone; selling turns a heap into a
  // treasury, and a treasury into a wider granary that keeps next year's heap.
  // A bailiff who always feeds presides over a village that never improves; a
  // bailiff who always sells presides over funerals. That argument IS the
  // office, and it should be had by whoever holds it rather than settled here.
  //
  // What this handler will not do is let him decide it in the dark: `advise`
  // tells him what the village looks like, and he may ignore it.
  // WHAT A HUNGRY PARISH MAY DO TO A FULL BARN.
  //
  // One man ended a hundred and twenty days holding four hundred and seventy
  // eight sacks - more than a year's food for the whole village - while
  // twenty-four people starved around him. He was not wicked. He simply had no
  // reason to part with any of it: grain keeps, a hungry neighbour has no coin,
  // and the price only goes up.
  //
  // The answer is not to forbid hoarding, and it is not to seize the barn.
  // Both make the world flatter. It is to make holding EXPENSIVE at exactly the
  // moment holding is doing the harm:
  //
  //   in a hungry year the parish may buy your surplus at seven tenths of what
  //   it is worth, and you may not refuse
  //
  // So a farmer watching the village go short has a decision with a clock on
  // it. Sell now at the going rate to whoever can pay, or wait and be bought
  // out at a loss - and the longer he waits the likelier that becomes. The
  // rational move is to sell before it comes to this, which is the whole point:
  // the mechanism should mostly never fire, and should change behaviour anyway.
  //
  // It reaches only a genuine SURPLUS. A man's own year of food is untouchable,
  // however hungry the village - a parish that can take your last sack is not
  // a parish, it is a raid with paperwork.
  requisition: ({ world, actor, intent, salience, causes }) => {
    if (actor.office !== 'bailiff') {
      return { ok: false, code: 'no_office', reason: 'Only the bailiff may requisition.' };
    }
    const from = world.character(String(intent.params.from));
    if (!from) return { ok: false, code: 'no_target', reason: 'No such character.' };
    if (from.id === actor.id) return { ok: false, code: 'no_target', reason: 'Not from yourself.' };
    const good = String(intent.params.good ?? 'grain');

    // Only in a hungry year, and hunger is counted rather than asserted.
    const hungry = one<{ n: number }>(
      world.db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 1 AND food_days < 2',
    );
    const souls = one<{ n: number }>(world.db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 1');
    const share = (hungry?.n ?? 0) / Math.max(1, souls?.n ?? 1);
    if (share < 0.2) {
      return {
        ok: false,
        code: 'not_hungry',
        reason: 'The village is fed. A full barn is nobody’s business but his own.',
      };
    }

    // His own keep first, and it is not negotiable. A household of his size
    // eats about this much before the fields bear again.
    const house = householdOf(world.db, from.id);
    const KEEP_PER_HEAD = 14;
    const untouchable = Math.max(KEEP_PER_HEAD, house.members.length * KEEP_PER_HEAD);
    const held = world.stock(from.id, good as Good);
    const surplus = Math.floor(held - untouchable);
    if (surplus < 5) {
      return {
        ok: false,
        code: 'no_surplus',
        reason: `${from.name} holds ${Math.floor(held)} ${good}, and needs ${untouchable} to see his own through.`,
      };
    }

    // Seven tenths. Below what anybody would take willingly, above robbery -
    // and paid out of the treasury, which is what the treasury is for.
    const reference = REFERENCE_PRICE[good] ?? 1;
    const price = Math.round(reference * 0.7 * 100) / 100;
    const purse = treasury(world.db);
    const affordable = Math.floor(purse / Math.max(0.01, price));
    const qty = Math.min(surplus, affordable, 60);
    if (qty < 1) {
      return { ok: false, code: 'no_treasury', reason: 'The common purse cannot pay for it.' };
    }
    const paid = Math.round(qty * price * 10) / 10;

    world.addStock(from.id, good as Good, -qty);
    world.addStock('parish', good as Good, qty);
    world.addCoin(from.id, paid);
    addToTreasury(world.db, -paid);

    // He is not a criminal and the village does not treat him as one - but
    // everybody can see he had to be made to, and that is worth something.
    world.addStanding(from.id, -0.06);
    world.addStanding(actor.id, 0.1);

    const params = {
      actor: actor.name, target: from.name, qty, good, coin: paid,
      lost: Math.round((qty * reference - paid) * 10) / 10,
    };
    const eventId = world.emit(
      {
        type: 'Requisitioned',
        placeId: actor.placeId,
        actorId: actor.id,
        targetId: from.id,
        visibility: 'public',
        salience: 0.85,
        textKey: 'ev.requisitioned',
        textParams: params,
        payload: { qty, good, paid, price, reference, share },
      },
      causes,
    );
    // He will remember who did this, and so will everyone who watched.
    applyFeeling(world.db, from.id, actor.id, { rivalry: 0.2, trust: -0.15 }, eventId, world.tick, 0);
    return ok(eventId, 'ev.requisitioned', params);
  },

  // A SACK PUT BY IS A SACK THAT KEEPS.
  //
  // Loose grain loses a fiftieth a day; stored grain loses a sixth of that. Over
  // a winter that is a fifth of a private hoard against four hundredths of a
  // stored one, and it is the whole reason a granary is worth its fee.
  store: ({ world, actor, intent, salience, causes }) => {
    const place = world.place(actor.placeId);
    if (!place || place.kind !== 'granary') {
      return { ok: false, code: 'no_granary', reason: 'There is nowhere here to put it.' };
    }
    const good = String(intent.params.good ?? 'grain');
    const qty = Math.max(1, Math.floor(Number(intent.params.qty ?? 1)));
    const res = depositInGranary(world.db, {
      placeId: place.id,
      level: place.level,
      keeperId: place.ownerId,
      actorId: actor.id,
      good: good as Good,
      qty,
      tick: world.tick,
    });
    if (!res.ok) return { ok: false, code: res.code, reason: res.reason };

    // `deposit` has already taken it out of his hands - it holds the whole
    // transaction, fee and tithe included. Subtracting here as well charged him
    // twice for the same sack.
    const params = {
      actor: actor.name, qty: res.credited, good, place: place.name,
      fee: Math.round((res.fee + res.tithe) * 10) / 10,
    };
    return ok(
      world.emit(
        { type: 'Stored', placeId: place.id, actorId: actor.id, visibility: 'local', salience, textKey: 'ev.stored', textParams: params, payload: { ...res } },
        causes,
      ),
      'ev.stored',
      params,
    );
  },

  // AND TAKING IT BACK, WHICH IS THE PROMISE THE BUILDING HAS TO KEEP.
  //
  // Your own store is yours. The parish store is the OFFICE to open and never
  // the keeper. And the keeper has no title at all to what lies under his roof -
  // which is the thing a granary must guarantee before anybody will use one.
  withdraw: ({ world, actor, intent, salience, causes }) => {
    const place = world.place(actor.placeId);
    if (!place || place.kind !== 'granary') {
      return { ok: false, code: 'no_granary', reason: 'There is nothing stored here.' };
    }
    const good = String(intent.params.good ?? 'grain');
    const qty = Math.max(1, Math.floor(Number(intent.params.qty ?? 1)));
    const res = withdrawFromGranary(world.db, {
      placeId: place.id,
      keeperId: place.ownerId,
      actorId: actor.id,
      ownerId: actor.id,
      office: actor.office,
      good: good as Good,
      qty,
      tick: world.tick,
    });
    if (!res.ok) return { ok: false, code: res.code, reason: res.reason };

    // Same on the way out: `withdraw` has already credited his inventory.
    const params = { actor: actor.name, qty: res.taken, good, place: place.name };
    return ok(
      world.emit(
        { type: 'Withdrawn', placeId: place.id, actorId: actor.id, visibility: 'local', salience, textKey: 'ev.withdrawn', textParams: params, payload: { ...res } },
        causes,
      ),
      'ev.withdrawn',
      params,
    );
  },

  dispose_estate: ({ world, actor, intent, salience, causes }) => {
    if (actor.office !== 'bailiff') {
      return { ok: false, code: 'no_office', reason: 'Only the bailiff may dispose of the parish estate.' };
    }
    const how = String(intent.params.how ?? 'advise');
    // From the common store, which is where estates actually land.
    const held = commonStore(world.db).filter((g) => g.qty > 0.5);
    if (held.length === 0) {
      return { ok: false, code: 'nothing', reason: 'The parish holds nothing.' };
    }

    // How hungry the village actually is, right now. Not a threshold - a fact
    // he is told, so that choosing wrongly is a choice and not an accident.
    const hungry = one<{ n: number }>(
      world.db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 1 AND food_days < 2',
    );
    const souls = one<{ n: number }>(world.db, 'SELECT COUNT(*) AS n FROM characters WHERE alive = 1');
    const share = (hungry?.n ?? 0) / Math.max(1, souls?.n ?? 1);
    const advice = share > 0.25 ? 'share' : 'sell';

    if (how === 'advise') {
      const params = { actor: actor.name, hungry: hungry?.n ?? 0, advice };
      return ok(
        world.emit(
          { type: 'EstateWeighed', placeId: actor.placeId, actorId: actor.id, visibility: 'public', salience: 0.4, textKey: 'ev.estateWeighed', textParams: params, payload: { advice, share, held } },
          causes,
        ),
        'ev.estateWeighed',
        params,
      );
    }

    if (how === 'share') {
      // To whoever is nearest the end, and to nobody who has enough of their own.
      const needy = all<{ id: string; name: string; food_days: number }>(
        world.db,
        `SELECT id, name, food_days FROM characters
          WHERE alive = 1 AND food_days < 3 AND id != ?
          ORDER BY food_days ASC LIMIT 12`,
        actor.id,
      );
      if (needy.length === 0) return { ok: false, code: 'nobody_hungry', reason: 'Nobody is short.' };

      let given = 0;
      for (const g of held) {
        if (!['grain', 'bread', 'flour', 'meat'].includes(g.good)) continue;
        let left = Math.floor(g.qty);
        for (const person of needy) {
          if (left < 1) break;
          const take = Math.min(left, 3);
          const got = outOfCommonStore(world.db, g.good, take, world.tick);
          if (got <= 0) break;
          world.addStock(person.id, g.good as Good, got);
          left -= take;
          given += take;
        }
      }
      if (given === 0) return { ok: false, code: 'nothing', reason: 'Nothing there is food.' };

      // Feeding people out of the common store is the most visible thing an
      // office can do, and the village remembers who did it.
      world.addStanding(actor.id, 0.12);
      const params = { actor: actor.name, qty: given, souls: needy.length };
      return ok(
        world.emit(
          { type: 'EstateShared', placeId: actor.placeId, actorId: actor.id, visibility: 'public', salience: 0.8, textKey: 'ev.estateShared', textParams: params, payload: { given, advice } },
          causes,
        ),
        'ev.estateShared',
        params,
      );
    }

    if (how === 'sell') {
      // Sold to whoever in the village can pay, at the reference. No coin is
      // created: it comes out of real purses and lands in the treasury.
      let taken = 0;
      let coin = 0;
      for (const g of held) {
        const price = REFERENCE_PRICE[g.good] ?? 1;
        let left = Math.floor(g.qty);
        const buyers = all<{ id: string; coin: number }>(
          world.db,
          'SELECT id, coin FROM characters WHERE alive = 1 AND coin >= ? AND id != ? ORDER BY coin DESC LIMIT 8',
          price, actor.id,
        );
        for (const b of buyers) {
          if (left < 1) break;
          const afford = Math.floor(b.coin / price);
          const qty = Math.min(left, afford, 10);
          if (qty < 1) continue;
          const paid = Math.round(qty * price * 10) / 10;
          world.addCoin(b.id, -paid);
          const sold = outOfCommonStore(world.db, g.good, qty, world.tick);
          if (sold <= 0) continue;
          world.addStock(b.id, g.good as Good, sold);
          addToTreasury(world.db, paid);
          left -= qty;
          taken += qty;
          coin += paid;
        }
      }
      if (taken === 0) return { ok: false, code: 'no_buyer', reason: 'Nobody in the village can pay for it.' };

      const params = { actor: actor.name, qty: taken, coin: Math.round(coin * 10) / 10 };
      return ok(
        world.emit(
          { type: 'EstateSold', placeId: actor.placeId, actorId: actor.id, visibility: 'public', salience: 0.7, textKey: 'ev.estateSold', textParams: params, payload: { taken, coin, advice } },
          causes,
        ),
        'ev.estateSold',
        params,
      );
    }

    return { ok: false, code: 'bad_params', reason: 'share, sell, or advise.' };
  },

  provide: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const owed = openSupportsOf(world.db, actor.id).find((s) => s.motherId === to.id);
    if (!owed) return { ok: false, code: 'nothing_owed', reason: 'You owe her nothing.' };
    if (actor.coin < MAINTENANCE_COIN) {
      return { ok: false, code: 'no_coin', reason: `That wants ${MAINTENANCE_COIN} coin and there is ${Math.floor(actor.coin)}.` };
    }

    world.addCoin(actor.id, -MAINTENANCE_COIN);
    world.addCoin(to.id, MAINTENANCE_COIN);
    recordMaintenance(world.db, owed.id, MAINTENANCE_COIN, world.tick);
    if (!owed.acknowledged) acknowledge(world.db, owed.id);

    // Meeting it earns back a little of what neglect cost. Slowly - a name is
    // easier to lose than to get back, and everybody knows how long he took.
    world.addStanding(actor.id, 0.04);
    const params = { actor: actor.name, target: to.name, coin: MAINTENANCE_COIN };
    const eventId = world.emit(
      { type: 'KeepPaid', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'public', salience: Math.max(salience, 0.5), textKey: 'ev.keepPaid', textParams: params, payload: { supportId: owed.id, paidTotal: owed.paidTotal + MAINTENANCE_COIN } },
      causes,
    );
    applyFeeling(world.db, to.id, actor.id, { trust: 0.08, rivalry: -0.06 }, eventId, world.tick, 0);
    return ok(eventId, 'ev.keepPaid', params);
  },

  // THE WHOLE SUM, AND HE IS DONE.
  //
  // A hundred coin is a third of a year of a labourer's life and about an
  // eighth of every coin in the village. A man who has it pays once and is
  // finished; a man who has not pays five a month and passes a hundred inside
  // two years without ever being finished. Same guilt, different price,
  // decided by what he had when he incurred it.
  settle_keep: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const owed = openSupportsOf(world.db, actor.id).find((s) => s.motherId === to.id);
    if (!owed) return { ok: false, code: 'nothing_owed', reason: 'You owe her nothing.' };
    const due = settlementFor(owed);
    if (actor.coin < due) {
      return { ok: false, code: 'no_coin', reason: `A settlement wants ${due} coin and there is ${Math.floor(actor.coin)}.` };
    }

    world.addCoin(actor.id, -due);
    world.addCoin(to.id, due);
    recordSettlement(world.db, owed.id, due, world.tick);

    // Everything neglect took, back at once - and no more than that. Paying
    // does not make him admired; it makes him level.
    world.addStanding(actor.id, Math.abs(standingCostOf(owed)));
    const params = { actor: actor.name, target: to.name, coin: due };
    const eventId = world.emit(
      { type: 'KeepSettled', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'public', salience: 0.85, textKey: 'ev.keepSettled', textParams: params, payload: { supportId: owed.id, coin: due } },
      causes,
    );
    applyFeeling(world.db, to.id, actor.id, { trust: 0.2, rivalry: -0.25 }, eventId, world.tick, 0);
    return ok(eventId, 'ev.keepSettled', params);
  },

  flirt: rungHandler('flirt'),
  court: rungHandler('court'),
  kiss: rungHandler('kiss'),
  intimacy: rungHandler('intimacy'),
  // The grammar's own name for the fourth rung. Kept as well as `intimacy` so a
  // world already running on this verb does not lose its history.
  lie_with: rungHandler('intimacy'),

  // Asking to pay for company. The answer belongs entirely to the person being
  // asked: she may name a different price, refuse this particular man for a
  // reason of her own, or - if she has come to feel something - stop treating
  // it as trade at all. That autonomy is not a scruple bolted on the side. It
  // is the whole difference between an occupation that makes stories and a
  // vending machine that makes transactions.
  proposition: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    if (actor.age < 18 || to.age < 18) return { ok: false, code: 'not_adult', reason: 'No.' };
    const offered = Math.max(0, Number(intent.params.coin ?? 0));
    if (actor.coin < offered) return { ok: false, code: 'no_coin', reason: 'Not enough in the purse.' };

    const place = world.place(actor.placeId);
    const rel = getRelationship(world.db, to.id, actor.id);
    // What she asks depends on the house she is in, what she thinks of him, and
    // how badly she needs the money this week.
    const houseRate = place && place.kind === 'brothel' ? customaryWage('brothel') : 5;
    const dislike = rel.dims.rivalry > 0.3 || rel.dims.affection < -0.1;
    const asking = Math.round((houseRate + (dislike ? 3 : 0) - rel.dims.affection * 2) * 10) / 10;
    const params = { actor: actor.name, target: to.name, coin: offered, asking };

    if (dislike || offered < asking) {
      const eventId = world.emit(
        { type: 'Declined', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'private', salience, textKey: dislike ? 'ev.refusedHim' : 'ev.namesHerPrice', textParams: params, payload: { asking } },
        causes,
      );
      return ok(eventId, dislike ? 'ev.refusedHim' : 'ev.namesHerPrice', params);
    }

    // Real coin, from a real purse, and the house takes its share.
    world.addCoin(actor.id, -offered);
    const cut = place && place.kind === 'brothel' && place.ownerId && place.ownerId !== to.id
      ? Math.round(offered * clamp01(place.toll) * 10) / 10
      : 0;
    world.addCoin(to.id, offered - cut);
    if (cut > 0 && place && place.ownerId) world.addCoin(place.ownerId, cut);

    const eventId = world.emit(
      { type: 'PaidForCompany', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'private', salience: Math.max(salience, 0.6), textKey: 'ev.paidForCompany', textParams: params, payload: { coin: offered, house: cut } },
      causes,
    );

    // AN HOUR THAT IS ACTUALLY SPENT. Coin left the purse and the world said
    // one flat sentence back - Jan paid twice and got nothing to be in. The
    // scene is written the way this world writes everything intimate: the
    // room, the candles, the screen, the invitation - and then the door
    // closes, because the world does not depict the act, it simulates what
    // follows (ADR: constitution). What follows is here: an hour of rest in
    // a warm room (condition), a need answered, and a face he has now seen.
    world.emit(
      {
        type: 'PrivateHour',
        placeId: actor.placeId,
        actorId: to.id,
        targetId: actor.id,
        visibility: 'private',
        salience: 0.7,
        textKey: 'scene.privateHour',
        textParams: { actor: to.name },
      },
      [{ parentId: eventId, kind: 'triggered_by', weight: 1 }],
    );
    const needsAfter = { ...actor.needs };
    needsAfter.intimacy = clamp01((needsAfter.intimacy ?? 0) - 0.6);
    needsAfter.belonging = clamp01((needsAfter.belonging ?? 0) - 0.2);
    world.saveNeeds(actor.id, needsAfter);
    run(
      world.db,
      'UPDATE characters SET condition = MIN(1, COALESCE(condition, 0.5) + 0.1) WHERE id = ?',
      actor.id,
    );
    // An hour is an hour: he is not free again the same breath.
    world.setBusy(actor.id, world.tick + 1, 'company');
    // A WOMAN WHO SELLS COMPANY CAN CONCEIVE TOO.
    //
    // Less often than a wife, and the reason is not biology: somebody whose
    // living depends on not being pregnant takes care, and a wife lying with
    // her husband is not trying to avoid anything. One chance in twenty against
    // one in five. What follows from it is not shame - it is an obligation with
    // a price, and the price is in birth.ts.
    if (to.gender === 'f' && couldConceive(world.db, to) && actor.gender === 'm') {
      const carrying = conceive(
        world.db, to.id, actor.id, world.tick, world.rng, conceptionChance('paid'),
      );
      if (carrying) {
        // Nobody knows yet, including her. `acknowledged` stays false until
        // somebody says it aloud, and until then it costs him nothing at all.
        openSupport(world.db, actor.id, to.id, null, world.tick, false);
      }
    }

    // Paid company is not courtship and the feelings know the difference - but
    // a regular is still somebody you know, and in time that can change.
    applyFeeling(world.db, to.id, actor.id, { familiarity: 0.1, trust: 0.03 }, eventId, world.tick, 0);
    applyFeeling(world.db, actor.id, to.id, { familiarity: 0.1, desire: 0.05 }, eventId, world.tick, 0);
    return ok(eventId, 'ev.paidForCompany', params);
  },

  comfort: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const needs = { ...to.needs };
    needs.belonging = clamp01((needs.belonging ?? 0) - 0.25);
    world.saveNeeds(to.id, needs);
    const params = { actor: actor.name, target: to.name };
    const eventId = world.emit(
      { type: 'Comforted', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'local', salience, textKey: 'ev.comforted', textParams: params },
      causes,
    );
    react(world, to.id, actor.id, { kind: 'comfort' }, eventId, {
      key: 'mem.comforted',
      params: { other: actor.name },
      kind: 'RELATIONSHIP',
      emotion: 0.6,
    });
    return ok(eventId, 'ev.comforted', params);
  },

  threaten: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const needs = { ...to.needs };
    needs.safety = clamp01((needs.safety ?? 0) + 0.3);
    world.saveNeeds(to.id, needs);
    const params = { actor: actor.name, target: to.name };
    const eventId = world.emit(
      { type: 'Threatened', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'local', salience, textKey: 'ev.threatened', textParams: params },
      causes,
    );
    react(world, to.id, actor.id, { kind: 'threaten' }, eventId, {
      key: 'mem.threatened',
      params: { other: actor.name },
      kind: 'TRAUMA',
      emotion: -0.8,
    });
    return ok(eventId, 'ev.threatened', params);
  },

  ask_about: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const subject = String(intent.params.subject).slice(0, 120);
    const params = { actor: actor.name, target: to.name, subject };
    const eventId = world.emit(
      { type: 'Asked', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'local', salience, textKey: 'ev.asked', textParams: params, payload: { subject } },
      causes,
    );
    react(world, to.id, actor.id, { kind: 'converse', register: 'plain' }, eventId);

    // ASKING ABOUT A PERSON GETS AN ANSWER ABOUT THE PERSON. Jan asked Bela
    // about Noir and got a flash of nothing - the world knew what Bela thinks
    // of Noir and never said it. If the subject names somebody the asked one
    // can place, they answer with THEIR impression (their belief, not truth),
    // and whether that somebody is standing in the same room right now.
    const subjLower = subject.trim().toLowerCase();
    const about = world.livingCharacters().find(
      (c) => c.id !== actor.id && c.id !== to.id &&
        (c.name.toLowerCase() === subjLower || c.name.toLowerCase().split(' ')[0] === subjLower || c.id === subject),
    );
    if (about) {
      const relTo = getRelationship(world.db, to.id, about.id);
      const bondTA = bondBetween(world.db, to.id, about.id);
      const impression = impressionKey(relTo, bondTA && bondTA.publicKnowledge ? bondTA.kind : null);
      const hereNow = about.placeId === to.placeId;
      world.emit(
        {
          type: 'Reacted',
          placeId: to.placeId,
          actorId: to.id,
          targetId: actor.id,
          visibility: 'local',
          salience: 0.4,
          textKey: hereNow ? 'say.aboutHere' : 'say.aboutKnown',
          textParams: { actor: to.name, name: about.name, impression },
          payload: { to: actor.id, shiftKey: null, shiftParams: {} },
        },
        [{ parentId: eventId, kind: 'triggered_by', weight: 1 }],
      );
    }
    return ok(eventId, 'ev.asked', params);
  },

  teach: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const subject = String(intent.params.subject).slice(0, 120);
    const params = { actor: actor.name, target: to.name, subject };
    const eventId = world.emit(
      { type: 'Taught', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'local', salience, textKey: 'ev.taught', textParams: params, payload: { subject } },
      causes,
    );
    react(world, to.id, actor.id, { kind: 'teach' }, eventId);
    return ok(eventId, 'ev.taught', params);
  },

  steal: ({ world, actor, intent, salience, causes }) => {
    const good = String(intent.params.good) as Good;
    const qty = Math.max(1, Math.round(num(intent.params.qty, 1)));
    const place = world.place(actor.placeId);
    if (!place) return { ok: false, code: 'no_place', reason: 'Nowhere.' };
    // A GRANARY IS A BUILDING FULL OF OTHER PEOPLE'S GRAIN.
    //
    // Everywhere else in the world the goods on hand are the owner's own, so
    // reading `stock(place.ownerId)` is right. A granary is precisely the
    // exception: what is in it belongs to the twenty people who put it there,
    // and the keeper may be holding nothing of his own at all. So the one
    // building in the village that exists to concentrate food was the one
    // place a hungry man could never take any from - `No grain here`, standing
    // in front of two hundred sacks of it. Who he actually robs is whoever has
    // the most in the store, which is also who has the most to say about it.
    let victimId = place.ownerId;
    if (place.kind === 'granary') {
      const heaps = heldAt(world.db, place.id)
        .filter((h) => h.good === good && h.qty >= qty)
        .sort((a, b) => b.qty - a.qty);
      if (heaps.length === 0) return { ok: false, code: 'no_stock', reason: `No ${good} here.` };
      victimId = heaps[0].ownerId;
      const took = pilfer(world.db, {
        placeId: place.id,
        actorId: actor.id,
        ownerId: victimId,
        good,
        qty,
        tick: world.tick,
        level: place.level,
      });
      if (took.qty < 1) return { ok: false, code: 'no_stock', reason: `No ${good} here.` };
    } else {
      if (!victimId) return { ok: false, code: 'no_owner', reason: 'Nothing here to take.' };
      if (world.stock(victimId, good) < qty) return { ok: false, code: 'no_stock', reason: `No ${good} here.` };
      world.addStock(victimId, good, -qty);
      world.addStock(actor.id, good, qty);
    }
    if (!victimId) return { ok: false, code: 'no_owner', reason: 'Nothing here to take.' };
    world.setTruth('stole', actor.id, good, 1);

    // Theft used to be free. Over 150 days one villager stole thirty times and
    // ended with an exactly average reputation, no accusations and no reprisals
    // - so of course it became the dominant way to get anything.
    //
    // The fix is not to catch every thief: certain detection would make
    // stealing suicide rather than a decision. What is certain is the TRACE.
    // The world writes down exactly what happened; how much the scene gives
    // away depends on where, when, and who was standing about, and whether
    // anybody ever links it back is the uncertain half.
    const here = world.charactersAt(place.id).filter((c) => c.id !== actor.id);
    const evidence = evidenceLeft(place.kind, world.time().phase, here.length, false);
    const crime = recordTheft(
      world.db, world.nextId('cr'), actor.id, victimId ?? null, place.id, good, qty, world.tick, evidence,
    );

    // Who actually notices scales with what the scene gives away, so a purse
    // lifted in a crowded square usually goes unremarked and a hand in the
    // bakery till at noon usually does not.
    const witnesses = here.filter(() => world.rng.chance(evidence));
    const seen = witnesses.length > 0;

    // Something in you knows. An unwitnessed theft still wears at a person
    // slowly; being seen at it is another matter entirely.
    world.addStanding(actor.id, seen ? -0.22 : -0.04);

    // Each witness forms their own private suspicion, and the strength of it
    // is how sure they are - not whether they are right.
    for (const w of witnesses) {
      suspectOf(world.db, w.id, actor.id, crime.id, 0.5 + evidence * 0.4, world.tick);
    }
    const params = { qty, good: `good.${good}`, place: place.name };
    // The owner counts their stores. They may not know WHO, but they know they
    // are short, and a man who keeps finding his granary light starts watching.
    const victim = world.character(victimId);
    if (victim && victim.id !== actor.id) {
      sawThat(world, victim.id, 'stole', seen ? actor.id : victimId, good, seen ? 1 : 0);
      // Even unseen, the owner knows their stores are short, and a man who
      // keeps finding his granary light begins to have his ideas about who.
      suspectOf(world.db, victim.id, actor.id, crime.id, seen ? 0.9 : evidence * 0.35, world.tick);
    }

    const eventId = world.emit(
      {
        type: 'Stolen',
        placeId: place.id,
        actorId: actor.id,
        targetId: victimId,
        visibility: witnesses.length > 0 ? 'local' : 'private',
        salience,
        textKey: 'ev.stolen',
        textParams: params,
        payload: { good, qty, witnesses: witnesses.map((w) => w.id) },
      },
      causes,
    );
    // Only those who actually saw it form the belief and the grudge - but they
    // form both, and one of them may be the owner.
    for (const w of witnesses) {
      react(world, w.id, actor.id, { kind: 'sawWrongdoing' }, eventId, {
        key: 'mem.sawSteal',
        params: { other: actor.name },
        kind: 'KNOWLEDGE',
        emotion: -0.6,
      });
    }
    // Being robbed is worse than seeing a robbery.
    if (victim && seen) {
      react(world, victim.id, actor.id, { kind: 'seized', severity: 0.7 }, eventId, {
        key: 'mem.seizedFromMe',
        params: { other: actor.name },
        kind: 'TRAUMA',
        emotion: -0.85,
      });
    }
    return ok(eventId, 'ev.stolen', params);
  },

  set_price: ({ world, actor, intent, salience, causes }) => {
    const good = String(intent.params.good) as Good;
    const price = Math.max(0.1, num(intent.params.price, 1));
    const place = world.place(actor.placeId);
    if (!place) return { ok: false, code: 'no_place', reason: 'Nowhere.' };
    if (place.ownerId !== actor.id) return { ok: false, code: 'not_owner', reason: `${place.name} is not yours.` };
    const old = world.price(place.id, good);
    const applied = world.setPrice(place.id, good, price, true);
    if (old !== null && Math.abs(applied - old) < 0.05) {
      return { ok: false, code: 'price_capped', reason: `The price of ${good} cannot move further.` };
    }
    const pct = old && old > 0 ? Math.round(((applied - old) / old) * 100) : 0;
    const key = old !== null && applied > old ? 'ev.priceUp' : 'ev.priceDown';
    const params = { actor: actor.name, good: `good.${good}`, place: place.name, price: applied, pct };
    return ok(
      world.emit(
        { type: 'PriceChanged', placeId: place.id, actorId: actor.id, visibility: 'public', salience, textKey: key, textParams: params, payload: { good, from: old, to: applied, pct } },
        causes,
      ),
      key,
      params,
    );
  },

  lend: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    // Lending to yourself moved coin from your purse to your purse and wrote a
    // contract obliging you to repay yourself with interest.
    if (to.id === actor.id) {
      return { ok: false, code: 'no_target', reason: 'You cannot lend to yourself.' };
    }
    const coin = Math.max(1, num(intent.params.coin, 0));
    if (actor.coin < coin) return { ok: false, code: 'no_coin', reason: 'Not enough coin.' };
    const days = Math.max(1, Math.round(num(intent.params.days, 5)));
    world.addCoin(actor.id, -coin);
    world.addCoin(to.id, coin);
    const cid = world.nextId('con');
    run(
      world.db,
      `INSERT INTO contracts (id, kind, creditor_id, debtor_id, principal, due_tick, collateral_place_id, status)
       VALUES (?, 'loan', ?, ?, ?, ?, NULL, 'active')`,
      cid,
      actor.id,
      to.id,
      coin,
      world.tick + days * 4,
    );
    world.setTruth('owes', to.id, actor.id, coin);
    const params = { actor: actor.name, target: to.name, coin: Math.round(coin), days };
    const eventId = world.emit(
      { type: 'Lent', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'local', salience, textKey: 'ev.lent', textParams: params, payload: { contract: cid, coin, days } },
      causes,
    );
    react(world, to.id, actor.id, { kind: 'gift', good: 'coin', qty: 1, selfMade: false, costShare: coin / Math.max(1, actor.coin) }, eventId);
    return ok(eventId, 'ev.lent', params);
  },

  repay: ({ world, actor, intent, salience, causes }) => {
    const c = world.contract(String(intent.params.contract));
    if (!c || c.status !== 'active') return { ok: false, code: 'no_contract', reason: 'No such debt.' };
    if (c.debtorId !== actor.id) return { ok: false, code: 'not_debtor', reason: 'Not your debt.' };
    // What is owed is the principal plus what it has cost to be owed. Without
    // interest a loan is a gift with paperwork, and nobody would rather be a
    // creditor than a friend.
    const owed = amountDue(c.principal, (world.tick - (c.dueTick - 20)) / 4);
    if (actor.coin < owed) {
      return { ok: false, code: 'no_coin', reason: `That comes to ${owed} now, with what it has cost to owe it.` };
    }
    world.addCoin(actor.id, -owed);
    world.addCoin(c.creditorId, owed);
    run(world.db, "UPDATE contracts SET status = 'repaid' WHERE id = ?", c.id);
    world.setTruth('owes', c.debtorId, c.creditorId, 0);
    const cred = world.character(c.creditorId);
    const params = { actor: actor.name, target: cred ? cred.name : '?', coin: Math.round(owed) };
    const eventId = world.emit(
      { type: 'Repaid', placeId: actor.placeId, actorId: actor.id, targetId: c.creditorId, visibility: 'local', salience, textKey: 'ev.repaid', textParams: params, payload: { contract: c.id } },
      causes,
    );
    react(world, c.creditorId, actor.id, { kind: 'promiseKept' }, eventId);
    return ok(eventId, 'ev.repaid', params);
  },

  demand_repayment: ({ world, actor, intent, salience, causes }) => {
    const c = world.contract(String(intent.params.contract));
    if (!c || c.status !== 'active') return { ok: false, code: 'no_contract', reason: 'No such debt.' };
    if (c.creditorId !== actor.id) return { ok: false, code: 'not_creditor', reason: 'Not the creditor.' };
    const debtor = world.character(c.debtorId);
    if (!debtor) return { ok: false, code: 'no_target', reason: 'No debtor.' };
    const params = { actor: actor.name, target: debtor.name, coin: Math.round(c.principal) };
    const eventId = world.emit(
      { type: 'RepaymentDemanded', placeId: actor.placeId, actorId: actor.id, targetId: debtor.id, visibility: 'local', salience, textKey: 'ev.repaymentDemanded', textParams: params, payload: { contract: c.id } },
      causes,
    );
    react(world, debtor.id, actor.id, { kind: 'refuse' }, eventId);
    return ok(eventId, 'ev.repaymentDemanded', params);
  },

  seize_collateral: ({ world, actor, intent, salience, causes }) => {
    const c = world.contract(String(intent.params.contract));
    if (!c || c.status !== 'active') return { ok: false, code: 'no_contract', reason: 'No such debt.' };
    if (c.creditorId !== actor.id) return { ok: false, code: 'not_creditor', reason: 'Not the creditor.' };
    if (world.tick < c.dueTick) return { ok: false, code: 'not_due', reason: 'Not yet due.' };
    const debtor = world.character(c.debtorId);
    if (!debtor) return { ok: false, code: 'no_target', reason: 'No debtor.' };
    let what = '';
    if (c.collateralPlaceId) {
      run(world.db, 'UPDATE places SET owner_id = ? WHERE id = ?', actor.id, c.collateralPlaceId);
      const pl = world.place(c.collateralPlaceId);
      what = pl ? pl.name : 'property';
    } else {
      const take = Math.min(debtor.coin, c.principal);
      world.addCoin(debtor.id, -take);
      world.addCoin(actor.id, take);
      what = `${Math.round(take)}`;
    }
    run(world.db, "UPDATE contracts SET status = 'seized' WHERE id = ?", c.id);
    world.addStanding(actor.id, -0.12);
    const params = { actor: actor.name, target: debtor.name, what };
    const eventId = world.emit(
      { type: 'CollateralSeized', placeId: actor.placeId, actorId: actor.id, targetId: debtor.id, visibility: 'public', salience, textKey: 'ev.collateralSeized', textParams: params, payload: { contract: c.id } },
      causes,
    );
    react(world, debtor.id, actor.id, { kind: 'seized', severity: 1 }, eventId, {
      key: 'mem.seizedFromMe',
      params: { other: actor.name },
      kind: 'TRAUMA',
      emotion: -0.9,
    });
    return ok(eventId, 'ev.collateralSeized', params);
  },

  forgive_debt: ({ world, actor, intent, salience, causes }) => {
    const c = world.contract(String(intent.params.contract));
    if (!c || c.status !== 'active') return { ok: false, code: 'no_contract', reason: 'No such debt.' };
    if (c.creditorId !== actor.id) return { ok: false, code: 'not_creditor', reason: 'Not the creditor.' };
    run(world.db, "UPDATE contracts SET status = 'forgiven' WHERE id = ?", c.id);
    world.setTruth('owes', c.debtorId, c.creditorId, 0);
    world.addStanding(actor.id, 0.15);
    const debtor = world.character(c.debtorId);
    const params = { actor: actor.name, target: debtor ? debtor.name : '?', coin: Math.round(c.principal) };
    const eventId = world.emit(
      { type: 'DebtForgiven', placeId: actor.placeId, actorId: actor.id, targetId: c.debtorId, visibility: 'public', salience, textKey: 'ev.debtForgiven', textParams: params, payload: { contract: c.id } },
      causes,
    );
    react(world, c.debtorId, actor.id, { kind: 'debtForgiven', amount: c.principal }, eventId, {
      key: 'mem.forgaveMe',
      params: { other: actor.name },
      kind: 'DEBT',
      emotion: 0.8,
    });
    return ok(eventId, 'ev.debtForgiven', params);
  },

  accuse: ({ world, actor, intent, salience, causes }) => {
    const target = world.character(String(intent.params.target));
    if (!target) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const crime = String(intent.params.crime).slice(0, 60);
    // An accusation has to be made to STICK, and three things decide whether it
    // does: what the scene gave away, whether the accuser genuinely holds the
    // suspicion, and how many other people quietly hold the same one. A charge
    // pulled out of the air costs the accuser instead.
    const pid = world.propositionId('stole', target.id, crime);
    const held = whatTheyThink(world, actor.id, pid);
    const believes = held !== null && held.value > 0.5;
    const open = strongestCaseAgainst(world.db, target.id);
    const bailiff = one<{ id: string }>(
      world.db, "SELECT id FROM characters WHERE office = 'bailiff' AND alive = 1",
    );
    const strength = open ? proofStrength(world.db, open, actor.id, bailiff?.id === actor.id) : 0;
    // Half is the standard of proof. Below it the village is unconvinced, and
    // the thief walks - which is exactly the room theft needs to stay a gamble
    // rather than a death sentence.
    const justified = open !== null && (believes || bailiff?.id === actor.id) && strength >= 0.5;
    if (!justified) world.addStanding(actor.id, -0.1);

    // Proven, and the penalty is graduated by RECORD rather than by the size
    // of the theft: a first offence is survivable, a career is not. The fine
    // reaches only as far as a purse goes; what follows a person past their
    // last coin is the sentence, and the fact that everybody now knows.
    let fine = 0;
    if (justified && open) {
      markSolved(world.db, open.id, world.tick);
      const priors = Math.max(0, convictions(world.db, target.id).count - 1);
      const p = penaltyFor(priors, open.value);
      const owed = Math.round(Math.min(target.coin, p.fine + target.coin * p.confiscate) * 10) / 10;
      if (owed > 0) {
        world.addCoin(target.id, -owed);
        // Restitution to whoever was robbed - the accuser recovers it on their
        // behalf, which is what makes bringing a charge worth the trouble -
        // and the parish takes a share if there is anybody to hold it.
        const restitution = Math.round(owed * 0.7 * 10) / 10;
        const claimant = open.victimId ? world.character(open.victimId) : null;
        world.addCoin(claimant && claimant.alive ? claimant.id : actor.id, restitution);
        if (bailiff) addToTreasury(world.db, owed - restitution);
        else world.addCoin(actor.id, owed - restitution);
        fine = owed;
      }
      world.addStanding(target.id, p.standing);
      world.addStanding(actor.id, 0.08);

      // The sentence, which is the half that money cannot settle. Everyone
      // present forms their own view of the convicted, individually, and it is
      // those individual views that close doors afterwards.
      for (const w of world.charactersAt(actor.placeId)) {
        if (w.id === target.id) continue;
        suspectOf(world.db, w.id, target.id, open.id, 0.8, world.tick);
      }
      if (p.sentence === 'labour') {
        world.setBusy(target.id, world.tick + 8, 'sentence:labour');
      } else if (p.sentence === 'exile') {
        world.setBusy(target.id, world.tick + 16, 'sentence:exile');
      }
    }
    const params = { actor: actor.name, target: target.name, crime };
    const eventId = world.emit(
      {
        type: 'Accused',
        placeId: actor.placeId,
        actorId: actor.id,
        targetId: target.id,
        visibility: 'public',
        salience: justified ? Math.max(salience, 0.8) : salience,
        textKey: justified && fine > 0 ? 'ev.accusedFined' : 'ev.accused',
        textParams: { ...params, coin: fine },
        payload: { crime, justified, fine },
      },
      causes,
    );
    react(world, target.id, actor.id, { kind: justified ? 'trueAccusation' : 'falseAccusation' }, eventId);
    return ok(eventId, 'ev.accused', params);
  },

  bribe: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const coin = Math.max(1, num(intent.params.coin, 0));
    if (actor.coin < coin) return { ok: false, code: 'no_coin', reason: 'Not enough coin.' };
    world.addCoin(actor.id, -coin);
    world.addCoin(to.id, coin);
    world.setTruth('took_bribe', to.id, actor.id, 1);
    const params = { actor: actor.name, target: to.name, coin: Math.round(coin) };
    return ok(
      world.emit(
        { type: 'Bribed', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'private', salience, textKey: 'ev.bribed', textParams: params, payload: { coin } },
        causes,
      ),
      'ev.bribed',
      params,
    );
  },

  promise: ({ world, actor, intent, salience, causes }) => {
    const to = world.character(String(intent.params.to));
    if (!to) return { ok: false, code: 'no_target', reason: 'No such character.' };
    const what = String(intent.params.what).slice(0, 160);
    const params = { actor: actor.name, target: to.name, what };
    const eventId = world.emit(
      { type: 'Promised', placeId: actor.placeId, actorId: actor.id, targetId: to.id, visibility: 'local', salience, textKey: 'ev.promised', textParams: params, payload: { what } },
      causes,
    );
    run(
      world.db,
      `INSERT INTO memories (id, character_id, kind, subject_ids, text_key, text_params, salience, emotion, certainty, source, event_id, created_tick, faded)
       VALUES (?, ?, 'PROMISE', ?, 'ev.promised', ?, 0.6, 0.2, 1, 'witnessed', ?, ?, 0)`,
      world.nextId('mem'),
      to.id,
      j([actor.id]),
      j(params),
      eventId,
      world.tick,
    );
    return ok(eventId, 'ev.promised', params);
  },

  claim_office: ({ world, actor, intent, salience, causes }) => {
    const office = String(intent.params.office);
    const holder = one<{ name: string }>(
      world.db,
      'SELECT name FROM characters WHERE office = ? AND alive = 1',
      office,
    );
    if (holder) return { ok: false, code: 'office_taken', reason: `${holder.name} holds it.` };
    world.setTruth('wants_office', actor.id, office, 1);
    const params = { actor: actor.name, office: `office.${office}` };
    return ok(
      world.emit(
        { type: 'OfficeClaimed', placeId: actor.placeId, actorId: actor.id, visibility: 'public', salience, textKey: 'ev.officeClaimed', textParams: params, payload: { office } },
        causes,
      ),
      'ev.officeClaimed',
      params,
    );
  },

  support: ({ world, actor, intent, salience, causes }) => {
    const who = world.character(String(intent.params.who));
    if (!who) return { ok: false, code: 'no_target', reason: 'No such character.' };
    if (who.id === actor.id) return { ok: false, code: 'self', reason: 'Your own voice does not count for you.' };
    const office = String(intent.params.office);
    world.addStanding(who.id, 0.04);

    // DURING AN OPEN ELECTION, SUPPORT IS A VOICE - public, by name, and
    // changeable until the count, the way a village vote always worked.
    // Outside a window it stays what it was: a public endorsement.
    const voted = castBallot(world.db, office, actor.id, who.id, world.tick);

    const params = { actor: actor.name, target: who.name, office: `office.${office}` };
    const eventId = world.emit(
      {
        type: voted ? 'Voted' : 'Supported',
        placeId: actor.placeId, actorId: actor.id, targetId: who.id,
        visibility: 'public', salience: voted ? Math.max(salience, 0.55) : salience,
        textKey: voted ? 'ev.voted' : 'ev.supported', textParams: params,
        payload: { office, voted },
      },
      causes,
    );
    react(world, who.id, actor.id, { kind: 'publicSupport' }, eventId);
    return ok(eventId, voted ? 'ev.voted' : 'ev.supported', params);
  },

  distribute_relief: ({ world, actor, intent, salience, causes }) => {
    const good = String(intent.params.good) as Good;
    const qty = Math.max(1, Math.round(num(intent.params.qty, 1)));
    const place = world.place(actor.placeId);
    if (actor.office === 'none' && (!place || place.ownerId !== actor.id)) {
      return { ok: false, code: 'no_authority', reason: 'No office and no ownership to give from.' };
    }
    if (world.stock(actor.id, good) < qty) return { ok: false, code: 'no_stock', reason: `Not enough ${good}.` };
    const needy = world
      .livingCharacters()
      .filter((c) => c.id !== actor.id && (c.needs.hunger ?? 0) > 0.4)
      .sort((a, b) => (b.needs.hunger ?? 0) - (a.needs.hunger ?? 0))
      .slice(0, qty);
    if (needy.length === 0) return { ok: false, code: 'no_needy', reason: 'Nobody is going hungry.' };
    world.addStock(actor.id, good, -needy.length);
    for (const n of needy) world.addStock(n.id, good, 1);
    world.addStanding(actor.id, 0.18);
    const params = { actor: actor.name, qty: needy.length, good: `good.${good}` };
    const eventId = world.emit(
      { type: 'ReliefDistributed', placeId: actor.placeId, actorId: actor.id, visibility: 'public', salience, textKey: 'ev.reliefDistributed', textParams: params, payload: { good, to: needy.map((n) => n.id) } },
      causes,
    );
    for (const n of needy) {
      react(world, n.id, actor.id, { kind: 'gift', good, qty: 1, selfMade: false, costShare: 0.2 }, eventId, {
        key: 'mem.helpedWhenHungry',
        params: { other: actor.name },
        kind: 'RELATIONSHIP',
        emotion: 0.75,
      });
    }
    return ok(eventId, 'ev.reliefDistributed', params);
  },

  found: ({ world, actor, intent, salience, causes }) => {
    const name = String(intent.params.name).slice(0, 60);
    const kind = String(intent.params.kind);
    const coin = Math.max(0, num(intent.params.coin, 0));
    const FOUND_COST = 80;
    if (coin < FOUND_COST) return { ok: false, code: 'too_cheap', reason: `Needs at least ${FOUND_COST} coin.` };
    if (actor.coin < coin) return { ok: false, code: 'no_coin', reason: 'Not enough coin.' };
    // ANY VALIDATED BUILDING TYPE except the ones that are offices of the
    // village itself. The old hardcoded six predates the content tables.
    const types = all<{ id: string }>(world.db, 'SELECT id FROM building_types').map((r) => r.id);
    const forbidden = new Set(['square', 'manor', 'retreat', 'house']);
    const placeKind = types.includes(kind) && !forbidden.has(kind) ? kind : 'library';
    // WHERE IT STANDS is the founder's choice: phases=1 is next door, 2-3 is
    // the near countryside ("blízké okolí") - the road is laid with the walls.
    const phases = Math.max(1, Math.min(4, Math.round(num(intent.params.phases, 1))));
    world.addCoin(actor.id, -coin);
    const pid = world.nextId('pl');
    // GROUND BOUGHT IS STILL GROUND, and it has to be able to run out.
    //
    // A founded place used to be written with no acreage and no standing crop,
    // which put `yield_cap` at nought - and nought is precisely how the world
    // says "this place is unbounded". So eighty coin bought a field that
    // yielded for ever: twelve shifts lifted 75.7 sacks out of a crop that
    // never moved off zero, and the whole scarcity model was purchasable by
    // anybody with a purse.
    const land = FOUNDED_LAND[placeKind];
    run(
      world.db,
      `INSERT INTO places (id, name, kind, region, owner_id, toll, work_slots,
                           hectares, yield_pool, yield_regen, yield_cap)
       VALUES (?, ?, ?, ?, ?, 0, 2, ?, ?, ?, ?)`,
      pid,
      name,
      placeKind,
      world.place(actor.placeId)?.region ?? 'village',
      actor.id,
      land ? land.hectares : 0,
      land ? land.cap : 0,
      land ? land.regen : 0,
      land ? land.cap : 0,
    );
    run(
      world.db,
      'INSERT OR IGNORE INTO routes (from_id, to_id, phases) VALUES (?, ?, ?), (?, ?, ?)',
      actor.placeId, pid, phases,
      pid, actor.placeId, phases,
    );
    world.setTruth('owns', actor.id, pid, 1);
    world.addStanding(actor.id, 0.22);
    const params = { actor: actor.name, name };
    return ok(
      world.emit(
        {
          type: 'InstitutionFounded',
          placeId: pid,
          actorId: actor.id,
          visibility: 'public',
          salience: Math.max(salience, 0.9),
          textKey: 'ev.institutionFounded',
          textParams: params,
          payload: { place: pid, name, kind: placeKind, coin },
        },
        causes,
      ),
      'ev.institutionFounded',
      params,
    );
  },

  donate: ({ world, actor, intent, salience, causes }) => {
    const place = world.place(String(intent.params.to));
    if (!place) return { ok: false, code: 'no_place', reason: 'No such place.' };
    const coin = Math.max(0, num(intent.params.coin, 0));
    if (coin <= 0 || actor.coin < coin) return { ok: false, code: 'no_coin', reason: 'Nothing to give.' };
    world.addCoin(actor.id, -coin);
    if (place.ownerId) world.addCoin(place.ownerId, coin);
    world.addStanding(actor.id, 0.08);
    const params = { actor: actor.name, place: place.name };
    return ok(
      world.emit(
        { type: 'Donated', placeId: place.id, actorId: actor.id, visibility: 'public', salience, textKey: 'ev.donated', textParams: params, payload: { coin } },
        causes,
      ),
      'ev.donated',
      params,
    );
  },
};

/**
 * WHAT A NEWLY FOUNDED PIECE OF GROUND HOLDS.
 *
 * The seed is the reference: `src/seed/village.ts` gives every extraction site
 * either an acreage (a field, sown once a year by `turnTheYear` and gone when
 * it is reaped) or a pool with a trickle back (woodland, the well, the quarry -
 * `landRecovers` refills only ground with no hectares). Founded land is written
 * the same way or it is not the same world.
 *
 * A field is ONE hectare, which is the smallest piece of ground anybody would
 * call a field and a fifth of what the two seeded farms hold between them. It
 * bears a hundred sacks a year - about eighty coin at the reference - so buying
 * ground is an investment that pays back over a season rather than a purse
 * turned into an infinite harvest. Everything with no entry here is a building,
 * not ground, and a building has no crop: the pool stays at nought, which is
 * how the world says "unbounded" for a mill that makes flour out of grain.
 */
const FOUNDED_LAND: Record<string, { hectares: number; cap: number; regen: number }> = {
  farm: { hectares: 1, cap: 100, regen: 0 },
  forest: { hectares: 0, cap: 14, regen: 3 },
  well: { hectares: 0, cap: 30, regen: 10 },
  quarry: { hectares: 0, cap: 10, regen: 2 },
  // Nothing in the seed sinks a shaft, so a mine takes the quarry's numbers:
  // it is the same rock and the same two units a shift.
  mine: { hectares: 0, cap: 10, regen: 2 },
};

/** Short chains on purpose: pressure comes from single points of failure. */
/**
 * Everything a person can eat, in the order they would reach for it. The
 * VALUES live in `wages.ts` and are asked for through `canEat`; this is only
 * the order of preference.
 *
 * GRAIN BELONGS ON IT, and its absence killed people. `FOOD_DAYS.grain` has
 * been 1 since porridge was made a meal, `canEat('grain')` says yes, the
 * parish hands grain out as relief and the granary is full of it - and this
 * list, the one the filter actually runs over, did not mention it. Three of
 * four test characters starved to death with grain in their bags. It sits last
 * because nobody eats raw wheat while there is bread.
 */
const EDIBLE: Good[] = ['bread', 'meat', 'ale', 'grain'];

export const RECIPES: Partial<
  Record<string, { inputs: Partial<Record<Good, number>>; outputs: Partial<Record<Good, number>> }>
> = {
  // A HECTARE IS ABOUT FIFTEEN MAN-DAYS.
  //
  // Five to ten just to cut it with a sickle, and then binding, stooking,
  // carting, threshing and cleaning on top. Seven hectares hold 700 sacks, so a
  // shift that lifted three meant 233 days of work to bring in a harvest that
  // has eleven days to happen in - which is why the fields were worked every
  // waking hour and the mill and the oven stood empty.
  farm: { inputs: {}, outputs: { grain: 6 } },
  mill: { inputs: { grain: 3 }, outputs: { flour: 2 } },
  // SEVEN LOAVES TO A BAKING, NOT FOUR.
  //
  // Four was set by eye and it made the bread chain cost 88% of every shift the
  // village worked - 358 of 408 - so nobody could do anything else and any
  // hitch anywhere killed everybody. Measured, not argued: the whole chain from
  // ground to loaf is 3.83 shifts (field 1, mill 1, woods 0.5, well 0.33, oven
  // 1), and at four loaves that is 2.09 day-meals a shift against a village
  // that eats 748 a year.
  //
  // TEN, and it is not a taste judgement - it is what the money requires. The
  // chain costs 9.55 coin in inputs and wages; at anything under ten loaves a
  // baking, bread sells for less than it costs to make and no rational person
  // ever lights the oven. Ten also puts food at 35% of the village's labour and
  // leaves 265 shifts for everything else.
  //
  // `scripts/can-it-feed-itself.ts` recomputes all of this in a second. Run it
  // before touching any of these numbers. (The code once drifted to FORTY while
  // this comment said ten - a starving-world panic knob. Forty loaves out of
  // one flour is a mint, not an oven; ten is the measured number and porridge
  // in wages.ts is the floor that makes ten enough.)
  bakery: { inputs: { flour: 1, wood: 1, water: 1 }, outputs: { bread: 10 } },
  forest: { inputs: {}, outputs: { wood: 2 } },
  mine: { inputs: {}, outputs: { ore: 2 } },
  smithy: { inputs: { ore: 2, wood: 1 }, outputs: { tools: 1 } },
  tavern: { inputs: { grain: 2, water: 2 }, outputs: { ale: 3 } },
  cafe: { inputs: { grain: 1, water: 1 }, outputs: { ale: 2 } },
  well: { inputs: {}, outputs: { water: 3 } },
  quarry: { inputs: {}, outputs: { stone: 2 } },
};

/** What can simply be picked up in a place, with no inputs and no owner. */
export const GATHERABLE: Partial<Record<string, { good: Good; qty: number }>> = {
  park: { good: 'flowers', qty: 1 },
  forest: { good: 'wood', qty: 2 },
  library: { good: 'book', qty: 1 },
};

/**
 * WHERE A RECIPE COMES FROM.
 *
 * Content is rows now, not constants: `src/content` holds recipes, item types,
 * building types and the improvement ladder in tables, so a brewery can be
 * added by an author rather than by a programmer. Everything that used to read
 * `RECIPES[kind]` reads this instead.
 *
 * The fall-back to the constant is deliberate and temporary. The content tables
 * are filled by `seedContentFromConstants`, which lives in the seed, and the
 * seed is not this worker's file - so a world created before that line is added
 * would have empty tables, no recipe anywhere, and nobody able to work at all.
 * Falling back keeps such a world alive and identical to the one before the
 * migration. See `docs/chain-api-requests.md`: once the seed calls the
 * migration, the `??` here should go, and the constants should be read once at
 * world creation and never again.
 */
export function recipeOf(
  world: World,
  kind: string,
): { inputs: Partial<Record<Good, number>>; outputs: Partial<Record<Good, number>> } | undefined {
  return recipeFor(world.db, kind) ?? RECIPES[kind];
}

/** The same, for what can simply be picked up. */
export function gatherableOf(world: World, kind: string): { good: Good; qty: number } | undefined {
  return gatherableFor(world.db, kind) ?? GATHERABLE[kind];
}

export { validateShape };
