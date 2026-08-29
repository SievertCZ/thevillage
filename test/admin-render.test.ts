// THE IMAGE DESK, AS AN EXECUTABLE CHECK.
//
// Three things are proved here, and the first is the reason the desk exists.
//
// 1. THE ROOT IS ALWAYS THERE. Whatever core an administrator types, the
//    composed prompt ends in all four HOUSE_ROOT phrases and the framing for
//    its kind, and it starts with the core. The style of the world is one
//    decision, made once, appended in code - a test that quotes the phrases
//    verbatim is what keeps a refactor from quietly dropping one.
//
// 2. AN ID IS A FILENAME. The subject id becomes `data/art/<id>.jpg`, so the
//    composer must refuse anything outside one strict alphabet. `../evil` is
//    the canonical intruder and it must not get a picture.
//
// 3. NO PAINTER, HONEST ANSWER. With no provider configured the route answers
//    503 no_renderer - checked through the same pure gate the route calls, so
//    no HTTP server has to stand up for the fact to be a fact.
//
// Run: node --no-warnings --test test/admin-render.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeAdminRender, renderGate } from '../src/adapter/admin.ts';
import { HOUSE_NEG, HOUSE_ROOT, hashOf } from '../src/visual/identity.ts';

test('composed prompt carries the core and every house-root phrase', () => {
  const core = 'a squat earthenware jug of dark beer, foam at the rim';
  const c = composeAdminRender({ subjectId: 'good_beer', kind: 'thing', prompt: core });
  assert.equal(c.ok, true);
  if (!c.ok) return;
  assert.ok(c.spec.prompt.startsWith(core), 'the core opens the prompt');
  for (const phrase of HOUSE_ROOT) {
    assert.ok(c.spec.prompt.includes(phrase), `root phrase present: ${phrase}`);
  }
  assert.ok(c.spec.prompt.includes('single object, centred'), 'thing framing present');
  assert.equal(c.spec.negative, HOUSE_NEG.thing);
  assert.equal(c.spec.shape, 'square');
  // Deterministic seed: the same id is the same picture across regenerations.
  assert.equal(c.spec.seed, hashOf('admin:good_beer') % 2_000_000_000);
});

test('a place is framed empty and lands in landscape', () => {
  const c = composeAdminRender({ subjectId: 'pl_brewery', kind: 'place', prompt: 'a small stone brewery by a stream' });
  assert.equal(c.ok, true);
  if (!c.ok) return;
  assert.ok(c.spec.prompt.includes('no people'));
  assert.equal(c.spec.negative, HOUSE_NEG.place);
  assert.equal(c.spec.shape, 'landscape_4_3');
});

test('a person is framed as a portrait, square', () => {
  const c = composeAdminRender({ subjectId: 'ch_novy', kind: 'person', prompt: 'a young brewer with flour on his sleeves' });
  assert.equal(c.ok, true);
  if (!c.ok) return;
  assert.ok(c.spec.prompt.includes('head and shoulders portrait'));
  assert.equal(c.spec.negative, HOUSE_NEG.person);
  assert.equal(c.spec.shape, 'square');
});

test('a given seed is respected instead of the derived one', () => {
  const c = composeAdminRender({ subjectId: 'good_beer', kind: 'thing', prompt: 'a jug', seed: 42 });
  assert.equal(c.ok, true);
  if (!c.ok) return;
  assert.equal(c.spec.seed, 42);
});

test('the subject id is a filename and is held to one alphabet', () => {
  for (const bad of ['../evil', '..%2Fevil', 'a b', 'good.beer', '']) {
    const c = composeAdminRender({ subjectId: bad, kind: 'thing', prompt: 'anything' });
    assert.equal(c.ok, false, `must refuse subject: ${JSON.stringify(bad)}`);
    if (!c.ok) assert.equal(c.error, 'bad_subject');
  }
});

test('an empty core and an unknown kind are refused', () => {
  const noCore = composeAdminRender({ subjectId: 'good_beer', kind: 'thing', prompt: '   ' });
  assert.equal(noCore.ok, false);
  if (!noCore.ok) assert.equal(noCore.error, 'empty_prompt');
  const badKind = composeAdminRender({ subjectId: 'good_beer', kind: 'diorama', prompt: 'a jug' });
  assert.equal(badKind.ok, false);
  if (!badKind.ok) assert.equal(badKind.error, 'bad_kind');
});

test('with no provider configured the route answers 503 no_renderer', () => {
  const saved: Record<string, string | undefined> = {};
  for (const k of ['FAL_KEY', 'ATELIER_BASE_URL', 'ATELIER_TOKEN', 'ATELIER_PROVIDER']) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  try {
    const gate = renderGate();
    assert.ok(gate, 'the gate refuses when nobody can paint');
    assert.equal(gate.status, 503);
    assert.equal(gate.body.error, 'no_renderer');
    assert.ok(gate.body.note.length > 0, 'the refusal explains itself');
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v !== undefined) process.env[k] = v;
  }
});
