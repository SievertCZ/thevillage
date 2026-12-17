// EXPERIMENT 001 - THE LIVING VILLAGE
//
// The world is seeded deliberately UNDER-PROVISIONED. Emergence does not come
// from clever agents, it comes from pressure: one mill, one bakery, a harvest
// short of what the village eats, an old debt, and an office about to fall
// vacant. Give thirty comfortable people a pleasant square and nothing happens.
//
// Nothing here scripts an outcome. These are conditions, not a plot.

import { ensureGranaryTables } from '../world/granary.ts';
import { j, run, type DB } from '../core/db.ts';
import type { Gender, Good, Motivation, Need, Office } from '../core/types.ts';
import { makeRng, normalize } from '../core/util.ts';
import { NATURES, NATURE_BY_ID, riskAversionFrom } from '../core/nature.ts';
import { createBond } from '../world/relationships.ts';
import { addBeast } from '../world/livestock.ts';
import { seedContentFromConstants } from '../content/from-constants.ts';
import { seedPurposes } from '../world/purposes.ts';

export const SEED_DEFAULT = 20260827;

type PlaceSeed = {
  id: string;
  name: string;
  kind: string;
  region?: string;
  owner?: string;
  toll?: number;
  slots?: number;
  /**
   * What the ground holds and how fast it comes back, per phase. Only natural
   * ground has these: a bakery is limited by flour and a field is limited by
   * the field. Set so the two farms together yield about four sacks a phase -
   * roughly what thirty-one people need to eat, with nothing spare. Scarcity
   * is the point; every social system downstream runs on it.
   * CHECK THE ARITHMETIC BEFORE CHANGING THESE.
   *
   * They were first set to 2.2 a phase per farm, which reads like a reasonable
   * number and is not: two farms x 2.2 x four phases is 17.6 sacks a day for
   * thirty-four people who each eat about one. The village could not survive
   * even if every soul spent every hour reaping - so a third starved, theft
   * became the only remaining answer (six hundred of them in a hundred and
   * twenty days), and nobody ever had the slack to stand in a bakery and make
   * bread out of three separate ingredients.
   *
   * The test is one line: `regen x farms x 4` against the number of mouths.
   * Six a phase gives 48 sacks a day against 34 mouths - about a third over,
   * which is enough to live on, enough to be worth stealing, and still little
   * enough that a bad week is felt. Scarcity is the point; unsurvivable is not
   * scarcity, it is a countdown.
   */
  yield?: { cap: number; regen: number };
  /**
   * Acreage, for ground that grows. SEVEN hectares between the two fields,
   * deliberately one short of what the village needs:
   *
   *     34 people x 22 days   =  748 sacks a year
   *     7 hectares x 100      =  700
   *
   * Nobody starves in a good year and nobody gets through a bad one, which is
   * what makes clearing the eighth hectare somebody's problem rather than a
   * button. It costs stone, timber and a fortnight of paid labour, and the man
   * who pays for it gets the harvest - so the pressure to expand and the money
   * to do it land on the same person.
   */
  hectares?: number;
};

export const PLACE_SEEDS: PlaceSeed[] = [
  { id: 'pl_square', name: 'Central Square', kind: 'square', slots: 0 },
  { id: 'pl_bakery', name: 'The Bakery', kind: 'bakery', owner: 'ch_mara', toll: 0.3, slots: 2 },
  { id: 'pl_mill', name: 'The Mill', kind: 'mill', owner: 'ch_orin', toll: 0.4, slots: 2 },
  { id: 'pl_cafe', name: 'The Café', kind: 'cafe', owner: 'ch_tovin', toll: 0.2, slots: 2 },
  { id: 'pl_library', name: 'The Library', kind: 'library', slots: 1 },
  { id: 'pl_park', name: 'The Park', kind: 'park', slots: 0 },
  { id: 'pl_granary', name: 'The Granary', kind: 'granary', owner: 'ch_bela', slots: 1 },
  // A FIELD IS GLEANED, AND GLEANING IS NOT FREE.
  //
  // Anybody may put in a shift on somebody else's land and keep what they
  // lift, less the owner's share - that is the door a hungry person without a
  // job walks through, and it is why nobody here has to starve. But the toll
  // was seeded at nothing, which made a field a machine that turns a phase of
  // anybody's time into three sacks out of thin air, and food stopped being
  // scarce at all. Just under half is a hard landlord and a survivable one:
  // a shift feeds you for two days, so you work most days or you go hungry,
  // and the two men who own the land get rich off other people's backs whether
  // they lift anything themselves or not. That is the pressure, and it is also
  // the politics.
  { id: 'pl_farm_n', name: 'North Field', kind: 'farm', owner: 'ch_hale', toll: 0.45, slots: 8, hectares: 4 },
  { id: 'pl_farm_s', name: 'South Field', kind: 'farm', owner: 'ch_dren', toll: 0.45, slots: 6, hectares: 3 },
  { id: 'pl_forest', name: 'The Woods', kind: 'forest', slots: 3, yield: { cap: 14, regen: 3 } },
  // THE WELL ON THE SQUARE.
  //
  // Common ground, no owner, no toll - water belongs to everybody. What it
  // costs is the walk and the carrying, which is the oldest price there is.
  // It is also, for exactly that reason, where the village meets.
  { id: 'pl_well', name: 'The Well', kind: 'well', slots: 2, yield: { cap: 30, regen: 10 } },
  { id: 'pl_quarry', name: 'The Quarry', kind: 'quarry', slots: 2, yield: { cap: 10, regen: 2 } },
  // THE COMMON PASTURE.
  //
  // Two head, which is forty per cent of what the village eats in a year and
  // deliberately not more: a beast takes four months to come on and only puts
  // on flesh while there is grass, so a plot yields ONE animal a year and never
  // three. Meat supplements the fields; it must never replace them, or nobody
  // sows anything again.
  { id: 'pl_pasture', name: 'The Common', kind: 'pasture', slots: 2 },
  // ABOVE THE VILLAGE.
  //
  // Empty, and owned by nobody. It is a site rather than a gift: whoever wants
  // it pays 120 coin, 30 stone and 40 timber that somebody had to quarry and
  // fell, and puts in a fortnight. Noir will be the first to want one badly
  // enough, and that is the only sense in which it is hers.
  //
  // Reached from the woods and from nowhere else - no road passes through it,
  // so nobody arrives here on their way to anything.
  { id: 'pl_ridge', name: 'The Ridge', kind: 'retreat', slots: 0 },
  // THE HOUSE ON THE HILL. The opposite of the Ridge in every respect.
  //
  // A retreat is where the world stops watching; a seat is where it watches
  // hardest - the house people come TO, where somebody is employed,
  // petitioned, paid and judged, and whose whole value is that everybody knows
  // whose it is. Empty at the start, and on the road, because a seat nobody can
  // reach is a folly.
  { id: 'pl_manor', name: 'Hollowell House', kind: 'manor', slots: 4 },
  // THE LANTERN HOUSE.
  //
  // A normal business: Sera owns it, two women work there, it has prices and
  // running costs and a reputation. What makes it worth building is not the
  // trade - it is that people drink here and say things they would never say
  // in the square, so it is the fastest road any piece of news has in the
  // village. Half the parish would not be seen going in. The other half knows
  // everything.
  { id: 'pl_lantern', name: 'The Lantern House', kind: 'brothel', owner: 'ch_sera', toll: 0.35, slots: 3 },
  { id: 'pl_church', name: 'The Chapel', kind: 'church', owner: 'ch_ivo', slots: 1 },
  { id: 'pl_row', name: "Weavers' Row", kind: 'house', slots: 0 },
  // Somewhere that is genuinely elsewhere. Every route inside the village is a
  // short walk, which left the travel model unexercised: crossing the square
  // and crossing the county cannot both be free. The market town is half a day
  // away, pays better for grain and charges less for iron - so going is worth
  // it, and going means being gone.
  { id: 'pl_town', name: 'Meridan Market', kind: 'square', owner: 'ch_veska', toll: 0, slots: 0, region: 'town' },
];

export const ROUTE_SEEDS: [string, string, number][] = [
  ['pl_square', 'pl_bakery', 1],
  ['pl_square', 'pl_cafe', 1],
  ['pl_square', 'pl_library', 1],
  ['pl_square', 'pl_park', 1],
  ['pl_square', 'pl_church', 1],
  ['pl_square', 'pl_row', 1],
  ['pl_square', 'pl_manor', 1],
  ['pl_manor', 'pl_ridge', 1],
  ['pl_square', 'pl_granary', 1],
  ['pl_bakery', 'pl_mill', 1],
  ['pl_mill', 'pl_farm_n', 1],
  ['pl_mill', 'pl_farm_s', 1],
  ['pl_granary', 'pl_farm_n', 1],
  ['pl_granary', 'pl_farm_s', 1],
  ['pl_park', 'pl_forest', 1],
  ['pl_forest', 'pl_ridge', 2],
  ['pl_well', 'pl_pasture', 1],
  ['pl_pasture', 'pl_farm_n', 1],
  ['pl_square', 'pl_well', 1],
  ['pl_well', 'pl_bakery', 1],
  ['pl_forest', 'pl_quarry', 1],
  ['pl_row', 'pl_cafe', 1],
  // Not on the square. A house like this is always one street back, which is
  // itself part of how it works: going there is a thing you can be seen doing.
  ['pl_cafe', 'pl_lantern', 1],
  ['pl_row', 'pl_lantern', 1],
  ['pl_library', 'pl_cafe', 1],
  // The only long road in the world so far. Three phases out, three back: you
  // cannot go and be home the same afternoon, and while you are away the
  // village carries on without you.
  ['pl_square', 'pl_town', 3],
];

type CharSeed = {
  id: string;
  name: string;
  tier: 0 | 1 | 2 | 3;
  gender: Gender;
  attractedTo: Gender[];
  age: number;
  place: string;
  coin: number;
  office?: Office;
  motivation: Partial<Record<Motivation, number>>;
  nature?: string;
  risk?: number;
  standing?: number;
  stock?: Partial<Record<Good, number>>;
};

/**
 * Six tier-3 characters sit on the pressure points: the miller owns the only
 * mill, the baker owns the only bakery and buys from him, the bailiff controls
 * the granary and her term is nearly up, the priest has standing and no money,
 * the café keeper hears everything, and the farmer is in debt to the miller.
 */
/**
 * WHAT A PERSON STARTS WITH, BY STANDING.
 *
 * The authored purses were character - the priest poor, the merchant rich -
 * and they were also the whole money supply: 1 018 coin for thirty-four
 * people, with the man who owned the biggest field holding eight. He could
 * not pay a single week of wages before selling a harvest nobody yet had
 * the coin to buy, so the fields went unworked and the village starved in
 * its second winter on every seed.
 *
 * So a floor by tier - a labourer a week's bread, a householder a month, a
 * notable a season - and working capital for every place a person owns,
 * enough to pay one pair of hands through a growing season. The authored
 * number still wins where it is higher; the merchant stays the merchant.
 * (The owner's instruction, 2026-09-03: purses by standing, and more coin in
 * the village than twenty a head.)
 */
const PURSE_FLOOR: Record<0 | 1 | 2 | 3, number> = { 0: 3, 1: 14, 2: 35, 3: 70 };
const WORKING_CAPITAL_PER_PLACE = 60;

export function startingPurse(c: { id: string; tier: 0 | 1 | 2 | 3; coin: number }): number {
  const owned = PLACE_SEEDS.filter((p) => p.owner === c.id).length;
  return Math.max(c.coin, PURSE_FLOOR[c.tier]) + owned * WORKING_CAPITAL_PER_PLACE;
}

const CHARACTERS: CharSeed[] = [
  {
    id: 'ch_orin', nature: 'pragmatic', name: 'Orin Vask', tier: 3, gender: 'm', attractedTo: ['f'], age: 48,
    place: 'pl_mill', coin: 140, office: 'miller',
    motivation: { WEALTH: 0.42, POWER: 0.22, KIN: 0.18, STATUS: 0.18 },
    risk: 0.35, standing: 0.45, stock: { grain: 6, flour: 3 },
  },
  {
    id: 'ch_mara', nature: 'guarded', name: 'Mara Teln', tier: 3, gender: 'f', attractedTo: ['m'], age: 39,
    place: 'pl_bakery', coin: 48, office: 'baker',
    motivation: { SURVIVAL: 0.3, WEALTH: 0.28, KIN: 0.24, STATUS: 0.18 },
    risk: 0.5, standing: 0.62, stock: { flour: 2, bread: 5, wood: 3 },
  },
  {
    id: 'ch_bela', nature: 'ambitious', name: 'Bela Ruskin', tier: 3, gender: 'f', attractedTo: ['m', 'f'], age: 54,
    place: 'pl_granary', coin: 95, office: 'bailiff',
    motivation: { POWER: 0.34, STATUS: 0.26, LEGACY: 0.22, WEALTH: 0.18 },
    risk: 0.4, standing: 0.7, stock: { grain: 14 },
  },
  {
    id: 'ch_ivo', nature: 'devoted', name: 'Ivo Sarn', tier: 3, gender: 'm', attractedTo: ['f'], age: 61,
    place: 'pl_church', coin: 12, office: 'priest',
    motivation: { FAITH: 0.44, STATUS: 0.2, LEGACY: 0.2, KIN: 0.16 },
    risk: 0.7, standing: 0.78, stock: { bread: 2 },
  },
  // THE LANTERN HOUSE.
  //
  // Sera keeps it and does not work it. Elara and Nissa do, and they are full
  // inhabitants of the village with their own purses, their own feelings and
  // their own refusals - not fixtures of a building. A provider who cannot say
  // no to a particular man for a reason of her own is a vending machine, and a
  // vending machine generates transactions where a person generates stories.
  {
    id: 'ch_sera', nature: 'pragmatic', name: 'Sera Vane', tier: 2, gender: 'f', attractedTo: ['m', 'f'], age: 41,
    place: 'pl_lantern', coin: 88,
    motivation: { WEALTH: 0.34, STATUS: 0.24, SECURITY: 0.24, POWER: 0.18 },
    risk: 0.5, standing: 0.42, stock: { ale: 10, bread: 3 },
  },
  {
    id: 'ch_elara', nature: 'guarded', name: 'Elara Finn', tier: 2, gender: 'f', attractedTo: ['m'], age: 27,
    place: 'pl_lantern', coin: 21,
    motivation: { SECURITY: 0.32, WEALTH: 0.26, INTIMACY: 0.24, BELONGING: 0.18 },
    risk: 0.4, standing: 0.38, stock: { ale: 2 },
  },
  {
    id: 'ch_nissa', nature: 'warm', name: 'Nissa Rue', tier: 3, gender: 'f', attractedTo: ['m', 'f'], age: 24,
    place: 'pl_lantern', coin: 14,
    motivation: { BELONGING: 0.3, INTIMACY: 0.28, WEALTH: 0.22, SECURITY: 0.2 },
    risk: 0.55, standing: 0.4, stock: {},
  },
  {
    id: 'ch_tovin', nature: 'watchful', name: 'Tovin Ashe', tier: 3, gender: 'm', attractedTo: ['m'], age: 34,
    place: 'pl_cafe', coin: 62,
    motivation: { WEALTH: 0.3, STATUS: 0.26, INTIMACY: 0.24, POWER: 0.2 },
    risk: 0.45, standing: 0.55, stock: { grain: 4, ale: 6 },
  },
  {
    id: 'ch_hale', nature: 'guarded', name: 'Hale Dorn', tier: 3, gender: 'm', attractedTo: ['f'], age: 43,
    place: 'pl_farm_n', coin: 8,
    motivation: { SURVIVAL: 0.36, KIN: 0.3, WEALTH: 0.18, VENGEANCE: 0.16 },
    risk: 0.55, standing: 0.5, stock: { grain: 3 },
  },
  {
    // The market has a keeper with a real purse and real stock. Without an
    // owner a stall buys with money that does not exist, and every price
    // difference becomes an exploit rather than an opportunity.
    id: 'ch_veska', nature: 'pragmatic', name: 'Veska Roon', tier: 2, gender: 'f', attractedTo: ['m'], age: 46,
    place: 'pl_town', coin: 220,
    motivation: { WEALTH: 0.4, STATUS: 0.2, SURVIVAL: 0.24, KIN: 0.16 },
    risk: 0.4, standing: 0.6, stock: { iron: 12, tools: 6, flour: 8 },
  },
  // Tier 2 - people with names, opinions and a stake
  {
    id: 'ch_dren', nature: 'pragmatic', name: 'Dren Coll', tier: 2, gender: 'm', attractedTo: ['f'], age: 50,
    place: 'pl_farm_s', coin: 22,
    motivation: { SURVIVAL: 0.34, WEALTH: 0.26, KIN: 0.24, STATUS: 0.16 }, stock: { grain: 4 },
  },
  {
    id: 'ch_maya', nature: 'warm', name: 'Maya Fenn', tier: 2, gender: 'f', attractedTo: ['m', 'f'], age: 29,
    place: 'pl_cafe', coin: 26,
    motivation: { INTIMACY: 0.3, STATUS: 0.22, SURVIVAL: 0.26, LEGACY: 0.22 },
  },
  {
    id: 'ch_sela', nature: 'devoted', name: 'Sela Ward', tier: 2, gender: 'f', attractedTo: ['m'], age: 31,
    place: 'pl_row', coin: 18,
    motivation: { KIN: 0.34, SURVIVAL: 0.3, INTIMACY: 0.2, WEALTH: 0.16 },
  },
  {
    id: 'ch_pell', nature: 'warm', name: 'Pell Ordo', tier: 2, gender: 'm', attractedTo: ['f'], age: 26,
    place: 'pl_square', coin: 9,
    motivation: { INTIMACY: 0.34, SURVIVAL: 0.26, STATUS: 0.22, WEALTH: 0.18 },
  },
  {
    id: 'ch_rike', nature: 'ambitious', name: 'Rike Bant', tier: 2, gender: 'm', attractedTo: ['f'], age: 37,
    place: 'pl_forest', coin: 14,
    motivation: { SURVIVAL: 0.36, WEALTH: 0.28, VENGEANCE: 0.2, KIN: 0.16 }, stock: { wood: 4 },
  },
  {
    id: 'ch_nessa', nature: 'guarded', name: 'Nessa Orr', tier: 2, gender: 'f', attractedTo: ['f'], age: 44,
    place: 'pl_library', coin: 31,
    motivation: { LEGACY: 0.34, STATUS: 0.24, FAITH: 0.22, KIN: 0.2 }, stock: { book: 2 },
  },
];

/** Simpler inhabitants: they work, eat, gossip and fill the square. */
const MINOR_NAMES = [
  'Tam Reed', 'Ona Vell', 'Kirr Dala', 'Sefa Munt', 'Bralt Ose', 'Wenna Kirk',
  'Dov Alder', 'Pia Lang', 'Hesk Torn', 'Ruen Voss', 'Alma Pike', 'Corin Way',
  'Jessa Hall', 'Nym Prosk', 'Oda Belan', 'Fenn Ryse', 'Lira Tost', 'Ash Vender',
];

const START_PLACES = ['pl_square', 'pl_row', 'pl_cafe', 'pl_farm_n', 'pl_farm_s', 'pl_forest'];

export function seedVillage(
  db: DB,
  seed = SEED_DEFAULT,
  locale = 'en',
  opts: { phaseSeconds?: number; epochMs?: number } = {},
): void {
  const rng = makeRng(seed);

  run(
    db,
    `INSERT OR REPLACE INTO world
       (id, name, seed, tick, rng_state, llm_enabled, locale, grammar_ver, epoch_ms, phase_seconds, created_at)
     VALUES (1, 'The Living Village', ?, 0, ?, 0, ?, '0.1.0', ?, ?, '2026-08-27T00:00:00Z')`,
    seed,
    seed,
    locale,
    opts.epochMs ?? 0,
    opts.phaseSeconds ?? 3600,
  );

  // Every good must have a use, and the uses are data so they can be extended
  // from outside without a release. See docs/content-canon-0.1.md section V.
  seedPurposes(db);

  // THE WORLD BEGINS AFTER THE HARVEST, NOT AT ZERO.
  //
  // The seed used to carry 6.9 days of food across 34 people, against a bread
  // chain that needs a week to find its feet - so every run opened with a
  // famine no scoring change could prevent, and half the village was dead
  // before the first loaf cooled. A real village never starts from nothing; it
  // starts the morning after the harvest came in, with bread on the shelf and
  // the parish store stocked. The scarcity the design runs on is the SECOND
  // winter, not the first breakfast.
  run(db, 'UPDATE characters SET food_days = 9 WHERE alive = 1');
  run(
    db,
    `INSERT INTO inventory (owner_id, good, qty) VALUES ('ch_mara', 'bread', 30)
       ON CONFLICT(owner_id, good) DO UPDATE SET qty = qty + 30`,
  );
  // ...and the comment above already promised "the parish store stocked" -
  // this line keeps the promise. A hundred sacks of the harvest's tithe in
  // the common store is what lets relief bridge the weeks before the bread
  // chain finds its feet: without it the third and fourth week were a spike
  // of sixty thefts, because the feast food ran out before the first real
  // baking rhythm arrived. The parish eats its cushion exactly once.
  ensureGranaryTables(db);
  run(
    db,
    // `= 100`, not `+ 100`. Every other statement in this seed is idempotent -
    // `INSERT OR REPLACE` throughout - and this one alone accumulated, so a
    // second call left the parish with two hundred sacks and a third with three
    // hundred. The comment above says the parish eats its cushion exactly once;
    // the SQL said otherwise. Seeding twice must describe the same village.
    `INSERT INTO granary_stores (place_id, owner_id, good, qty, since) VALUES ('pl_granary', 'parish', 'grain', 100, 0)
       ON CONFLICT(place_id, owner_id, good) DO UPDATE SET qty = 100`,
  );
  // Fills item_types, building_types, recipes and building_levels from the live
  // constants. Until this ran, a fresh world had empty content tables and every
  // recipe resolved to undefined - a village where nobody could work at all.
  seedContentFromConstants(db);

  // Two head on the common, belonging to the two men who own the fields -
  // which is how it always was: the people with land are the people with
  // beasts, and everybody else waters them for a wage.
  addBeast(db, 'beast_1', 'ch_hale', 'pl_pasture', 0);
  addBeast(db, 'beast_2', 'ch_dren', 'pl_pasture', 0);

  for (const p of PLACE_SEEDS) {
    run(
      db,
      `INSERT OR REPLACE INTO places (id, name, kind, region, owner_id, toll, work_slots, hectares, yield_pool, yield_regen, yield_cap)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      p.id,
      p.name,
      p.kind,
      p.region ?? 'village',
      p.owner ?? null,
      p.toll ?? 0,
      p.slots ?? 1,
      p.hectares ?? 0,
      // A field starts sown: its standing crop is its acreage's worth, and the
      // turn of the year replaces it every spring. Woodland and stone keep the
      // old steady trickle, because a tree can be felled in February.
      p.hectares ? p.hectares * 100 : (p.yield ? p.yield.cap : 0),
      p.yield ? p.yield.regen : 0,
      p.hectares ? p.hectares * 100 : (p.yield ? p.yield.cap : 0),
    );
  }
  for (const [a, b, phases] of ROUTE_SEEDS) {
    run(db, 'INSERT OR REPLACE INTO routes (from_id, to_id, phases) VALUES (?, ?, ?)', a, b, phases);
    run(db, 'INSERT OR REPLACE INTO routes (from_id, to_id, phases) VALUES (?, ?, ?)', b, a, phases);
  }

  const zeroNeeds = (): Record<Need, number> => ({
    hunger: 0.3,
    coin: 0.3,
    safety: 0.15,
    standing: 0.4,
    belonging: 0.25,
    intimacy: 0.2,
  });

  const insertChar = (c: CharSeed) => {
    const nature = NATURE_BY_ID.get(c.nature ?? 'pragmatic') ?? NATURES[4];
    const motivation = normalize({
      SURVIVAL: c.motivation.SURVIVAL ?? 0.05,
      WEALTH: c.motivation.WEALTH ?? 0.05,
      POWER: c.motivation.POWER ?? 0.05,
      KIN: c.motivation.KIN ?? 0.05,
      STATUS: c.motivation.STATUS ?? 0.05,
      FAITH: c.motivation.FAITH ?? 0.05,
      VENGEANCE: c.motivation.VENGEANCE ?? 0.03,
      LEGACY: c.motivation.LEGACY ?? 0.05,
      INTIMACY: c.motivation.INTIMACY ?? 0.08,
    } as Record<Motivation, number>);
    run(
      db,
      `INSERT OR REPLACE INTO characters
         (id, name, account_id, mind, tier, nature, sensitivities, gender, attracted_to, house_id, age, alive,
          place_id, coin, office, motivation, needs, risk_aversion, busy_until_tick, busy_with,
          intent_quota, standing, visual_identity_id, controller_token, steward_mode, food_days,
          condition, age_years)
       VALUES (?, ?, NULL, 'native', ?, ?, ?, ?, ?, NULL, ?, 1, ?, ?, ?, ?, ?, ?, 0, NULL, 12, ?, NULL, NULL, 0, 5,
          ?, ?)`,
      c.id,
      c.name,
      c.tier,
      nature.id,
      j(nature.sensitivities),
      c.gender,
      j(c.attractedTo),
      c.age,
      c.place,
      startingPurse(c),
      c.office ?? 'none',
      j(motivation),
      j(zeroNeeds()),
      c.risk ?? riskAversionFrom(nature.sensitivities),
      c.standing ?? 0.5,
      // A working life keeps a body in better condition than an idle one.
      c.tier >= 2 ? 0.6 : 0.55,
      c.age,
    );
    for (const [g, q] of Object.entries(c.stock ?? {})) {
      run(db, 'INSERT OR REPLACE INTO inventory (owner_id, good, qty) VALUES (?, ?, ?)', c.id, g, q);
    }
  };

  for (const c of CHARACTERS) insertChar(c);

  MINOR_NAMES.forEach((name, i) => {
    const gender: Gender = i % 2 === 0 ? 'f' : 'm';
    insertChar({
      id: `ch_m${String(i).padStart(2, '0')}`,
      name,
      tier: 1,
      gender,
      attractedTo: gender === 'f' ? ['m'] : ['f'],
      age: 20 + rng.int(40),
      place: rng.pick(START_PLACES),
      coin: 4 + rng.int(14),
      nature: rng.pick(['warm', 'guarded', 'ambitious', 'devoted', 'pragmatic', 'watchful']),
      motivation: {
        SURVIVAL: 0.3 + rng.next() * 0.15,
        WEALTH: 0.15 + rng.next() * 0.15,
        KIN: 0.12 + rng.next() * 0.15,
        INTIMACY: 0.1 + rng.next() * 0.2,
        STATUS: 0.08 + rng.next() * 0.1,
      },
      risk: 0.35 + rng.next() * 0.4,
      stock: rng.chance(0.7) ? { grain: 2, bread: 1 } : { grain: 1 },
    });
  });

  // --- prices: the bakery is already dearer than it should be -------------
  const price = (place: string, good: string, p: number) =>
    run(
      db,
      'INSERT OR REPLACE INTO prices (place_id, good, price, reference, last_change_tick) VALUES (?, ?, ?, ?, -99)',
      place,
      good,
      p,
      p,
    );
  price('pl_bakery', 'bread', 4.5);
  price('pl_bakery', 'flour', 6.0);
  price('pl_mill', 'flour', 5.0);
  price('pl_mill', 'grain', 2.2);
  price('pl_granary', 'grain', 2.0);
  price('pl_cafe', 'ale', 3.0);
  price('pl_cafe', 'bread', 5.0);
  // MEAT HAS A PRICE. It did not, and the world could slaughter but never
  // trade: a thousand portions - three thousand day-meals - sat with two
  // farmers while seventeen of thirty-four starved, because `sell` refuses a
  // good with no row and a native mind prices only what has one. Decided by
  // the owner 2026-09-03. The café is where a portion is bought and eaten;
  // dearer than bread per day, as the reference says it should be.
  price('pl_cafe', 'meat', 2.6);
  price('pl_forest', 'wood', 1.5);
  // Town prices differ from village prices, which is the entire reason to make
  // the journey - and the seed of a trade in grain that nobody has run yet.
  // Priced against what the mill's scarcity drift can legally reach, not
  // against its opening price - otherwise the town is undercut by day two and
  // the journey never pays. The mill's band tops out near 6.6.
  price('pl_town', 'grain', 7.5);
  price('pl_town', 'flour', 9.0);
  price('pl_town', 'iron', 5.0);
  price('pl_town', 'tools', 9.0);
  price('pl_town', 'meat', 3.4);

  // --- pre-existing history: conditions, not a plot -----------------------

  // Hale owes the miller money and the debt falls due on day two.
  run(
    db,
    `INSERT OR REPLACE INTO contracts (id, kind, creditor_id, debtor_id, principal, due_tick, collateral_place_id, status)
     VALUES ('con_00001', 'loan', 'ch_orin', 'ch_hale', 45, 8, 'pl_farm_n', 'active')`,
  );

  // Kinship and marriages that already exist.
  createBond(db, 'bond_00001', 'spouse', 'ch_mara', 'ch_dren', 0, { strength: 0.8 });
  createBond(db, 'bond_00002', 'sibling', 'ch_hale', 'ch_sela', 0, { strength: 0.7 });
  createBond(db, 'bond_00003', 'parent', 'ch_bela', 'ch_pell', 0, { strength: 0.8 });
  createBond(db, 'bond_00004', 'rival', 'ch_orin', 'ch_bela', 0, { strength: 0.6 });

  // Seeded feelings: an old kindness, an old grievance, a quiet attraction.
  const feel = (
    from: string,
    to: string,
    dims: Record<string, number>,
  ) =>
    run(
      db,
      `INSERT OR REPLACE INTO relationships (from_id, to_id, dims, last_cause, digest, interactions, last_interaction_tick, updated_tick)
       VALUES (?, ?, ?, '{}', '', 4, 0, 0)`,
      from,
      to,
      j({
        trust: 0, affection: 0, respect: 0, fear: 0, obligation: 0, rivalry: 0, desire: 0, familiarity: 0,
        ...dims,
      }),
    );

  feel('ch_hale', 'ch_orin', { trust: -0.35, fear: 0.4, obligation: 0.6, familiarity: 0.7, rivalry: 0.3 });
  feel('ch_orin', 'ch_hale', { trust: -0.1, respect: -0.2, familiarity: 0.7 });
  feel('ch_mara', 'ch_orin', { trust: -0.25, respect: 0.2, familiarity: 0.8, rivalry: 0.35 });
  feel('ch_orin', 'ch_mara', { respect: 0.3, familiarity: 0.8 });
  feel('ch_bela', 'ch_orin', { trust: -0.4, rivalry: 0.6, familiarity: 0.8 });
  feel('ch_orin', 'ch_bela', { trust: -0.3, rivalry: 0.6, fear: 0.2, familiarity: 0.8 });
  feel('ch_pell', 'ch_maya', { affection: 0.35, desire: 0.3, familiarity: 0.35 });
  feel('ch_maya', 'ch_pell', { affection: 0.15, desire: 0.1, familiarity: 0.35 });
  feel('ch_ivo', 'ch_hale', { affection: 0.4, trust: 0.5, familiarity: 0.6 });
  feel('ch_hale', 'ch_ivo', { trust: 0.55, respect: 0.5, familiarity: 0.6 });
  feel('ch_sela', 'ch_hale', { affection: 0.6, trust: 0.6, familiarity: 0.9 });
  feel('ch_hale', 'ch_sela', { affection: 0.6, trust: 0.6, familiarity: 0.9 });
  feel('ch_tovin', 'ch_pell', { affection: 0.3, desire: 0.35, familiarity: 0.4 });

  // Memories those feelings came from, so the causal graph has roots.
  const mem = (
    id: string,
    who: string,
    about: string,
    kind: string,
    key: string,
    params: Record<string, string>,
    salience: number,
    emotion: number,
  ) =>
    run(
      db,
      `INSERT OR REPLACE INTO memories (id, character_id, kind, subject_ids, text_key, text_params, salience, emotion, certainty, source, event_id, created_tick, faded)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0.9, 'seeded', NULL, 0, 0)`,
      id,
      who,
      kind,
      j([about]),
      key,
      j(params),
      salience,
      emotion,
    );

  mem('mem_00001', 'ch_hale', 'ch_orin', 'DEBT', 'mem.gift', { other: 'Orin Vask', what: 'coin' }, 0.85, -0.4);
  mem('mem_00002', 'ch_ivo', 'ch_hale', 'RELATIONSHIP', 'mem.comforted', { other: 'Hale Dorn' }, 0.7, 0.6);
  mem('mem_00003', 'ch_bela', 'ch_orin', 'EVENT', 'mem.lied', { other: 'Orin Vask' }, 0.8, -0.7);
  mem('mem_00004', 'ch_pell', 'ch_maya', 'AFFECTION', 'mem.metFirstTime', { other: 'Maya Fenn' }, 0.6, 0.5);

  // The mill is short of grain, so the bakery will be short of flour. The
  // first pressure of the world is already in place before anyone acts.
  run(db, "UPDATE inventory SET qty = 2 WHERE owner_id = 'ch_orin' AND good = 'grain'");
}
