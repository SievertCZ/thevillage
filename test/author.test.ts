// THE AUTHOR'S DOOR, PROVEN.
//
// The question this file answers is Jan's: "jak moc se Noir může zapojit do
// vytváření světa?" The design's answer (content-model-design.md §7) is: she
// may define what CAN exist, through the same ten-invariant validator as
// everybody else, and nothing she defines becomes an instance, a place, or a
// coin. This file is that answer as an executable check.
//
// The centerpiece is the mead scenario from the design doc, end to end:
//
//   1. Noir proposes `mead` and a recipe honey + water -> mead.
//      Honey does not exist. The validator REFUSES: an input must exist.
//   2. She authors `honey` - with a source (market) and a use (recipe input).
//   3. She re-validates, and the same draft now passes.
//   4. She publishes both. The tables carry them, added_by = 'noir', the
//      village hears about it as a public event -
//      and NOT ONE place, character, inventory row or coin has changed.
//
// Run: node --no-warnings --test test/author.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { all, one, openDb } from '../src/core/db.ts';
import { seedVillage } from '../src/seed/village.ts';
import { World } from '../src/world/engine.ts';
import { getItemType, getRecipe, recipesForKind } from '../src/content/store.ts';
import { purposesOf } from '../src/world/purposes.ts';
import { listImages } from '../src/visual/dataset.ts';
import {
  configuredAuthorToken,
  handleAuthor,
  type AuthorReply,
} from '../src/adapter/author.ts';

const TOKEN = 'test-author-token';

function freshWorld(): World {
  const db = openDb(':memory:');
  seedVillage(db, 20260829, 'en', { phaseSeconds: 3600, epochMs: 0 });
  return new World(db);
}

/** One call through the author's door, exactly as the server wires it. */
function call(
  world: World,
  method: string,
  path: string,
  body: Record<string, unknown> = {},
  token: string | null = TOKEN,
  configured: string | null = TOKEN,
): AuthorReply {
  return handleAuthor(world, { method, path, token, body }, configured);
}

/**
 * Everything invariant 9 protects, in one snapshot: how many of each instance
 * exist and where every coin in the world sits. If authoring moves ANY of
 * these numbers, the wall between definition and instance has a hole in it.
 */
function worldSnapshot(world: World): Record<string, number> {
  const db = world.db;
  const n = (sql: string): number => one<{ n: number }>(db, sql)?.n ?? 0;
  return {
    places: n('SELECT COUNT(*) AS n FROM places'),
    characters: n('SELECT COUNT(*) AS n FROM characters'),
    inventoryRows: n('SELECT COUNT(*) AS n FROM inventory'),
    inventoryUnits: one<{ n: number }>(db, 'SELECT COALESCE(SUM(qty), 0) AS n FROM inventory')?.n ?? 0,
    characterCoin: one<{ n: number }>(db, 'SELECT COALESCE(SUM(coin), 0) AS n FROM characters')?.n ?? 0,
    houseCoin: one<{ n: number }>(db, 'SELECT COALESCE(SUM(coin), 0) AS n FROM houses')?.n ?? 0,
    treasury: one<{ n: number }>(db, 'SELECT treasury AS n FROM world WHERE id = 1')?.n ?? 0,
  };
}

// ---------------------------------------------------------------------------
// The capability is off until it is switched on, and a wrong key opens nothing
// ---------------------------------------------------------------------------

test('unconfigured means 503 on every route - off is off, not open', () => {
  const world = freshWorld();
  for (const [method, path] of [
    ['POST', '/api/author/item-type'],
    ['POST', '/api/author/recipe'],
    ['POST', '/api/author/validate'],
    ['POST', '/api/author/purpose'],
    ['POST', '/api/author/image'],
    ['GET', '/api/author/content/recipes'],
  ] as const) {
    const r = call(world, method, path, { id: 'mead' }, TOKEN, null);
    assert.equal(r.status, 503, `${method} ${path} must be 503 when unconfigured`);
    assert.equal(r.body.error, 'authoring_not_configured');
  }
});

test('the default configuration comes from WORLD_AUTHOR_TOKEN in the environment', () => {
  assert.equal(configuredAuthorToken({}), null);
  assert.equal(configuredAuthorToken({ WORLD_AUTHOR_TOKEN: '' }), null);
  assert.equal(configuredAuthorToken({ WORLD_AUTHOR_TOKEN: '   ' }), null);
  assert.equal(configuredAuthorToken({ WORLD_AUTHOR_TOKEN: 'abc' }), 'abc');
});

test('a wrong or missing token is 403, and publishes nothing', () => {
  const world = freshWorld();
  for (const bad of ['wrong-token', '', null]) {
    const r = call(world, 'POST', '/api/author/item-type', { id: 'mead' }, bad as string | null);
    assert.equal(r.status, 403);
    assert.equal(r.body.error, 'bad_author_token');
  }
  assert.equal(getItemType(world.db, 'mead'), undefined);
});

// ---------------------------------------------------------------------------
// The mead scenario, end to end
// ---------------------------------------------------------------------------

const MEAD_DRAFT = {
  itemTypes: [{
    id: 'mead',
    nameKey: 'good.mead',
    capabilities: ['drink'],
    referencePrice: 2.5,
    foodDays: 0,
  }],
  recipes: [{
    id: 'make_mead',
    requiresCapability: 'brewing',
    inputs: { honey: 1, water: 2 },
    outputs: { mead: 2 },
    timePhases: 1,
  }],
};

test('mead: refused while honey does not exist, published once it does, and no instance or coin anywhere changed', () => {
  const world = freshWorld();
  const before = worldSnapshot(world);

  // 1. VALIDATE the proposal. Honey is not a thing in this world yet, and the
  //    dry run says so exactly - invariant 3, every input exists - without
  //    keeping anything.
  const first = call(world, 'POST', '/api/author/validate', MEAD_DRAFT);
  assert.equal(first.status, 200);
  assert.equal(first.body.ok, false);
  const errors = first.body.errors as { invariant: number; code: string; message: string }[];
  assert.ok(
    errors.some((e) => e.invariant === 3 && e.code === 'unknown_item' && /honey/.test(e.message)),
    `expected an unknown_item finding about honey, got ${JSON.stringify(errors)}`,
  );
  assert.equal(getItemType(world.db, 'mead'), undefined, 'a dry run keeps nothing');
  assert.equal(getRecipe(world.db, 'make_mead'), undefined);

  // Publishing for real is refused just the same - through the same validator.
  const refused = call(world, 'POST', '/api/author/publish', MEAD_DRAFT);
  assert.equal(refused.status, 422);
  assert.equal(refused.body.ok, false);
  assert.equal(getRecipe(world.db, 'make_mead'), undefined, 'refused means refused: nothing stayed');

  // 2. AUTHOR HONEY - with a source (bought at the market, like iron) and a
  //    use (something is made out of it). A single definition can stand alone.
  const honey = call(world, 'POST', '/api/author/item-type', {
    id: 'honey',
    capabilities: ['recipe_input'],
    referencePrice: 1.2,
    sourcedBy: 'market',
  });
  assert.equal(honey.status, 200, JSON.stringify(honey.body));
  assert.equal(honey.body.ok, true);
  assert.equal(getItemType(world.db, 'honey')?.addedBy, 'noir');

  // 3. RE-VALIDATE the same draft. Now it holds together.
  const second = call(world, 'POST', '/api/author/validate', MEAD_DRAFT);
  assert.equal(second.status, 200);
  assert.equal(second.body.ok, true, JSON.stringify(second.body.errors));

  // 4. PUBLISH BOTH - the item and the recipe land in one atomic draft,
  //    because neither can stand without the other.
  const published = call(world, 'POST', '/api/author/publish', MEAD_DRAFT);
  assert.equal(published.status, 200, JSON.stringify(published.body));
  assert.equal(published.body.ok, true);

  // The content tables now carry them, and every row says who wrote it.
  assert.equal(getItemType(world.db, 'mead')?.addedBy, 'noir');
  assert.equal(getRecipe(world.db, 'make_mead')?.addedBy, 'noir');
  assert.deepEqual(getRecipe(world.db, 'make_mead')?.inputs, { honey: 1, water: 2 });

  // The recipe is reachable through the capability, exactly like anything the
  // seed wrote: any house granting `brewing` can run it (the tavern's own
  // bound recipe still wins first place, as it should).
  const atTavern = recipesForKind(world.db, 'tavern', 'production');
  assert.ok(atTavern.some((r) => r.id === 'make_mead'), 'a brewing house can now make mead');
  assert.equal(atTavern[0].id, 'brew_ale', 'the tavern still brews its own ale first');

  // The village heard about it as PUBLIC news, at no cost to anybody.
  const news = all<{ text_params: string; visibility: string; payload: string }>(
    world.db,
    "SELECT text_params, visibility, payload FROM events WHERE type = 'ContentAuthored'",
  );
  assert.ok(news.length >= 3, 'honey, mead and the recipe each arrived as news');
  for (const e of news) assert.equal(e.visibility, 'public');
  assert.ok(news.some((e) => JSON.parse(e.text_params).name === 'mead'));
  assert.ok(news.every((e) => JSON.parse(e.payload).addedBy === 'noir'));

  // AND THE WORLD ITSELF DID NOT MOVE. No place appeared, nobody was born,
  // no shelf gained a jar, and every coin sits exactly where it sat. That is
  // the line: definition is not instance, and authoring cannot mint.
  assert.deepEqual(worldSnapshot(world), before);
  assert.equal(all(world.db, "SELECT owner_id FROM inventory WHERE good IN ('mead', 'honey')").length, 0,
    'defining mead put no mead in anybody\'s hands');
});

// ---------------------------------------------------------------------------
// The validator's teeth reach through the door
// ---------------------------------------------------------------------------

test('a conservation-violating recipe is rejected with the validator\'s own words', () => {
  const world = freshWorld();

  // Something from nothing, without land behind it.
  const conjured = call(world, 'POST', '/api/author/recipe', {
    id: 'conjure_bread',
    requiresCapability: 'baking',
    inputs: {},
    outputs: { bread: 5 },
    drawsLand: false,
  });
  assert.equal(conjured.status, 422);
  const e1 = (conjured.body.errors as { invariant: number; code: string; message: string }[])
    .find((e) => e.code === 'from_nothing');
  assert.ok(e1);
  assert.equal(
    e1.message,
    'conjure_bread yields 5 out of nothing. Extraction with no inputs is legal only against a finite, regenerating land pool - set drawsLand and give the building type a yield.',
  );

  // And the shortest money printer there is: more of its own input back.
  const printer = call(world, 'POST', '/api/author/recipe', {
    id: 'multiply_loaves',
    requiresCapability: 'baking',
    inputs: { bread: 1 },
    outputs: { bread: 2 },
  });
  assert.equal(printer.status, 422);
  const e2 = (printer.body.errors as { invariant: number; code: string; message: string }[])
    .find((e) => e.code === 'loop_of_gain');
  assert.ok(e2);
  assert.equal(
    e2.message,
    'multiply_loaves takes 1 bread and gives back 2 bread. A recipe that returns more of its own input than it consumed is a money printer.',
  );

  // Refused means refused.
  assert.equal(getRecipe(world.db, 'conjure_bread'), undefined);
  assert.equal(getRecipe(world.db, 'multiply_loaves'), undefined);
});

// ---------------------------------------------------------------------------
// Purposes: the graph accepts edges, and refuses output-from-nothing
// ---------------------------------------------------------------------------

test('a purpose can be authored, and a purpose that makes something from nothing cannot', () => {
  const world = freshWorld();

  const use = call(world, 'POST', '/api/author/purpose', {
    good: 'flowers',
    verb: 'press',
    inputs: { flowers: 1, book: 1 },
    outputs: {},
    noteKey: 'use.press',
  });
  assert.equal(use.status, 200, JSON.stringify(use.body));
  assert.ok(purposesOf(world.db, 'flowers').some((p) => p.verb === 'press' && p.addedBy === 'noir'));

  const forge = call(world, 'POST', '/api/author/purpose', {
    good: 'flowers',
    verb: 'conjure',
    inputs: {},
    outputs: { bread: 1 },
  });
  assert.equal(forge.status, 422);
  assert.match(String(forge.body.error), /must consume something/);
});

// ---------------------------------------------------------------------------
// Images: she may add pictures, never open gates
// ---------------------------------------------------------------------------

test('an authored image always lands with gate none, whatever was asked for', () => {
  const world = freshWorld();
  const somebody = all<{ id: string }>(world.db, 'SELECT id FROM characters LIMIT 1')[0];
  assert.ok(somebody);

  const r = call(world, 'POST', '/api/author/image', {
    subjectKind: 'character',
    subjectId: somebody.id,
    slot: 'portrait',
    url: '/art/authored_test.jpg',
    caption: 'a face, by an outside hand',
    gate: 'adult_private', // the ask that must not be honoured
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((r.body.image as { gate: string }).gate, 'none');
  assert.match(String(r.body.note), /gate_forced_none/);

  const rows = listImages(world.db, 'character', somebody.id)
    .filter((i) => i.url === '/art/authored_test.jpg');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].gate, 'none', 'the stored row is ungated');
  assert.equal(rows[0].addedBy, 'noir');
});

// ---------------------------------------------------------------------------
// Reading back: she designs against reality, not against a guess
// ---------------------------------------------------------------------------

test('GET /api/author/content/:kind returns what exists', () => {
  const world = freshWorld();
  const recipes = call(world, 'GET', '/api/author/content/recipes');
  assert.equal(recipes.status, 200);
  assert.ok((recipes.body.rows as { id: string }[]).some((r) => r.id === 'bake_bread'));

  const caps = call(world, 'GET', '/api/author/content/capabilities');
  assert.ok((caps.body.rows as { id: string }[]).some((c) => c.id === 'brewing'));

  const counts = call(world, 'GET', '/api/author/content/counts');
  assert.ok((counts.body.counts as Record<string, number>).recipes > 0);

  assert.equal(call(world, 'GET', '/api/author/content/nonsense').status, 404);
  assert.equal(call(world, 'POST', '/api/author/content/recipes').status, 405);
});
