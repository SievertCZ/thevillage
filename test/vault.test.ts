// THE VAULT LOADER, PROVEN WITHOUT THE NETWORK.
//
// Every test hands `loadVault` its own environment object, its own machine key
// and its own `fetch`, so nothing here reaches ATLAS and nothing reads this
// machine's real key. What the real vault answers is checked separately, by
// hand, against the live service - a fake proves this code, not that one.
//
// Run: node --no-warnings --test test/vault.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeVault, loadVault, machineKey, safeVaultBase, type VaultSecret } from '../src/core/vault.ts';

const SECRETS: VaultSecret[] = [
  { envKey: 'A_KEY', provider: 'custom', name: 'Project — A_KEY' },
  { envKey: 'B_KEY', provider: 'anthropic', name: 'Project — B_KEY' },
];

type Call = { url: string; headers: Record<string, string>; body: { provider: string; name: string; consumer: string } };

function fakeVault(answers: Record<string, { status?: number; body?: unknown; throws?: Error }>) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    calls.push({ url: String(url), headers: init?.headers as Record<string, string>, body });
    const a = answers[body.name] ?? { body: { secret: '' } };
    if (a.throws) throw a.throws;
    return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200 });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

test('without a machine key the vault is never asked', async () => {
  const v = fakeVault({});
  const env: Record<string, string | undefined> = {};
  const r = await loadVault({ env, secrets: SECRETS, machineKey: null, fetchImpl: v.fetchImpl });
  assert.equal(v.calls.length, 0);
  assert.deepEqual(env, {});
  assert.deepEqual(r, { loaded: [], missing: [], failed: [] });
});

test('WORLD_VAULT=0 switches the lookup off even with a machine key', async () => {
  const v = fakeVault({ 'Project — A_KEY': { body: { secret: 'aaa' } } });
  const env: Record<string, string | undefined> = { WORLD_VAULT: '0' };
  await loadVault({ env, secrets: SECRETS, machineKey: 'mk', fetchImpl: v.fetchImpl });
  assert.equal(v.calls.length, 0);
  assert.equal(env.A_KEY, undefined);
});

test('missing secrets are filled, by provider and exact name, with the machine key', async () => {
  const v = fakeVault({
    'Project — A_KEY': { body: { secret: ' aaa \n' } },
    'Project — B_KEY': { body: { secret: 'bbb' } },
  });
  const env: Record<string, string | undefined> = { ATLAS_BASE_URL: 'https://vault.example/api/v1/' };
  const r = await loadVault({ env, secrets: SECRETS, machineKey: 'mk', fetchImpl: v.fetchImpl });
  assert.equal(env.A_KEY, 'aaa');
  assert.equal(env.B_KEY, 'bbb');
  assert.deepEqual(r.loaded.sort(), ['A_KEY', 'B_KEY']);
  assert.equal(v.calls.length, 2);
  for (const c of v.calls) {
    assert.equal(c.url, 'https://vault.example/api/v1/integrations/internal/resolve');
    assert.equal(c.headers['x-worker-token'], 'mk');
  }
  const b = v.calls.find((c) => c.body.name === 'Project — B_KEY');
  assert.equal(b?.body.provider, 'anthropic');
});

test('a value already in the environment wins and is not even asked for', async () => {
  const v = fakeVault({
    'Project — A_KEY': { body: { secret: 'from-vault' } },
    'Project — B_KEY': { body: { secret: 'bbb' } },
  });
  const env: Record<string, string | undefined> = { A_KEY: 'local' };
  const r = await loadVault({ env, secrets: SECRETS, machineKey: 'mk', fetchImpl: v.fetchImpl });
  assert.equal(env.A_KEY, 'local');
  assert.equal(env.B_KEY, 'bbb');
  assert.deepEqual(v.calls.map((c) => c.body.name), ['Project — B_KEY']);
  assert.deepEqual(r.loaded, ['B_KEY']);
});

test('an empty secret or a 404 leaves the variable unset and is not a failure', async () => {
  const v = fakeVault({
    'Project — A_KEY': { body: { secret: '', baseUrl: null } },
    'Project — B_KEY': { status: 404, body: { message: 'not found' } },
  });
  const env: Record<string, string | undefined> = {};
  const warned: string[] = [];
  const r = await loadVault({ env, secrets: SECRETS, machineKey: 'mk', fetchImpl: v.fetchImpl, warn: (l) => warned.push(l) });
  assert.equal('A_KEY' in env, false);
  assert.equal('B_KEY' in env, false);
  assert.deepEqual(r.missing.sort(), ['A_KEY', 'B_KEY']);
  assert.deepEqual(r.failed, []);
  assert.deepEqual(warned, []);
});

test('one lookup failing does not stop the other, and nothing is thrown', async () => {
  const v = fakeVault({
    'Project — A_KEY': { throws: new Error('getaddrinfo ENOTFOUND') },
    'Project — B_KEY': { body: { secret: 'bbb' } },
  });
  const env: Record<string, string | undefined> = {};
  const warned: string[] = [];
  const r = await loadVault({ env, secrets: SECRETS, machineKey: 'mk', fetchImpl: v.fetchImpl, warn: (l) => warned.push(l) });
  assert.equal(env.A_KEY, undefined);
  assert.equal(env.B_KEY, 'bbb');
  assert.deepEqual(r.failed, ['A_KEY']);
  assert.equal(warned.length, 1);
  assert.match(warned[0], /A_KEY not loaded/);
});

test('a refused request (bad machine key) is a failure, not a value', async () => {
  const v = fakeVault({ 'Project — A_KEY': { status: 401, body: { secret: 'should-not-be-used' } } });
  const env: Record<string, string | undefined> = {};
  const r = await loadVault({ env, secrets: [SECRETS[0]], machineKey: 'wrong', fetchImpl: v.fetchImpl, warn: () => {} });
  assert.equal(env.A_KEY, undefined);
  assert.deepEqual(r.failed, ['A_KEY']);
});

test('the start-up line carries names only, never a value', async () => {
  const v = fakeVault({ 'Project — A_KEY': { body: { secret: 'super-secret-value' } } });
  const env: Record<string, string | undefined> = {};
  const warned: string[] = [];
  const r = await loadVault({ env, secrets: SECRETS, machineKey: 'mk-secret', fetchImpl: v.fetchImpl, warn: (l) => warned.push(l) });
  const line = describeVault(r) ?? '';
  assert.match(line, /loaded A_KEY/);
  assert.match(line, /no value for B_KEY/);
  for (const text of [line, ...warned]) {
    assert.equal(text.includes('super-secret-value'), false);
    assert.equal(text.includes('mk-secret'), false);
  }
  assert.equal(describeVault({ loaded: [], missing: [], failed: [] }), null);
});

test('the machine key never leaves for a plain-http or malformed address', async () => {
  for (const bad of ['http://vault.example/api/v1', 'ftp://vault.example', 'not a url']) {
    const v = fakeVault({ 'Project — A_KEY': { body: { secret: 'aaa' } } });
    const env: Record<string, string | undefined> = { ATLAS_BASE_URL: bad };
    const warned: string[] = [];
    const r = await loadVault({ env, secrets: SECRETS, machineKey: 'mk', fetchImpl: v.fetchImpl, warn: (l) => warned.push(l) });
    assert.equal(v.calls.length, 0, bad);
    assert.equal(env.A_KEY, undefined);
    assert.deepEqual(r.failed.sort(), ['A_KEY', 'B_KEY']);
    assert.equal(warned.length, 1);
  }
  assert.equal(safeVaultBase('https://atlas.noir.how/api/v1/'), 'https://atlas.noir.how/api/v1');
  assert.equal(safeVaultBase('http://127.0.0.1:3000/api/v1'), 'http://127.0.0.1:3000/api/v1');
});

test('redirects are refused, so the machine key cannot be forwarded', async () => {
  let seen: RequestInit | undefined;
  const fetchImpl = (async (_u: string | URL | Request, init?: RequestInit) => {
    seen = init;
    return new Response(JSON.stringify({ secret: 'aaa' }));
  }) as typeof fetch;
  await loadVault({ env: {}, secrets: [SECRETS[0]], machineKey: 'mk', fetchImpl });
  assert.equal(seen?.redirect, 'error');
});

test('the machine key is read from the environment first, trimmed', () => {
  assert.equal(machineKey({ ATLAS_WORKER_TOKEN: '  abc \n' }), 'abc');
});
