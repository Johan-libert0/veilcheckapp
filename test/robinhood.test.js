import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAINS, checkOnRobinhood, readPrices } from '../src/checker.js';
import { openDb } from '../src/db.js';
import { createExposure, largeWallets } from '../src/exposure.js';
import { createScores, tokens } from '../src/project-scores.js';

const address = (n) => '0x' + String(n).padStart(40, '0');

test('Robinhood Chain comes first', () => {
  assert.deepEqual(CHAINS.map((c) => c.id), ['robinhood', 'ethereum', 'base', 'arbitrum', 'unichain', 'linea']);
});

test('the lists have valid addresses and no repeats', () => {
  for (const list of [largeWallets.exchanges['Robinhood Chain'], tokens.tokens.map((t) => t.address.toLowerCase())]) {
    assert.ok(list.length && list.every((a) => /^0x[0-9a-f]{40}$/.test(a)));
    assert.equal(new Set(list).size, list.length);
  }
  assert.ok(tokens.tokens.every((t) => t.symbol && t.name));
});

test('prices are read from Ethereum, whatever the order of the networks', async (t) => {
  const asked = new Set();
  t.mock.method(globalThis, 'fetch', async (url) => {
    asked.add(url);
    return { ok: false, status: 500 };
  });
  assert.equal(await readPrices(), null);
  assert.deepEqual([...asked], CHAINS.find((c) => c.id === 'ethereum').rpcs);
});

test('Robinhood Chain Exposure counts money there only, but finds the key on any network', async (t) => {
  const onBase = CHAINS.find((c) => c.id === 'base').rpcs;
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    const { method } = JSON.parse(body);
    asked.push([url, method]);
    const result = { eth_getTransactionCount: onBase.includes(url) ? '0x2' : '0x0', eth_getBalance: '0x' + (10n ** 18n).toString(16), eth_getCode: '0x', eth_call: '0x' + '0'.repeat(64) }[method];
    return { ok: true, json: async () => ({ result }) };
  });
  const r = await checkOnRobinhood(address(1), { prices: async () => ({ USD: 1, ETH: 2000, BTC: 1 }) });
  assert.equal(r.status, 'seen');
  assert.equal(r.usd, 2000); // one ETH, though every network would have said one
  const main = CHAINS.find((c) => c.id === 'robinhood').rpcs;
  assert.ok(asked.filter(([, m]) => m === 'eth_getBalance' || m === 'eth_call').every(([url]) => main.includes(url)));
});

test('the two daily counts are kept apart, and one waits for the other', async () => {
  const db = openDb(':memory:');
  let busy = true;
  const list = { listed: '2026-01-01', exchanges: { Main: [address(1)] } };
  const count = createExposure({ db: db.chain, list, wait: () => busy, check: async (a) => ({ address: a, status: 'seen', usd: 5, valuePartial: false }) });
  await count.tick();
  assert.equal(count.read().ready, false);
  busy = false;
  await count.tick();
  assert.equal(count.read().totals.seen.usd, 5);
  assert.equal(db.exposureDays().length, 0);
});

test('counts made on different networks are never compared', async () => {
  const db = openDb(':memory:');
  let now = new Date('2026-01-01T01:00:00Z');
  const list = { listed: '2026-01-01', exchanges: { A: [address(1)] } };
  const run = (extra) => createExposure({ db, list: { ...list, ...extra }, now: () => now, check: async (a) => ({ address: a, status: 'seen', usd: 5, valuePartial: false }) });
  await run({}).tick();
  const changed = run({ networks: 'other' });
  await changed.tick(); // the same day, so it replaces the old count
  assert.equal(changed.read().listed, '2026-01-01 other');
  now = new Date('2026-01-02T01:00:00Z');
  const index = run({ networks: 'robinhood' });
  await index.tick();
  assert.deepEqual(index.read().history.map((d) => d.day), ['2026-01-02']);
});

test('an unfinished token check keeps the last finished one', async () => {
  const db = openDb(':memory:');
  let at = 0;
  let status = 'seen';
  const list = { listed: '2026-01-01', tokens: [{ address: address(1), symbol: 'A', name: 'A' }, { address: address(2), symbol: 'B', name: 'B' }] };
  const check = async (a) => {
    if (a === address(2)) throw new Error('down');
    return { checkedAt: `day ${at}`, tokens: [{ status, holders: [{ status: 'seen', powers: ['Owner'] }, { status: 'unseen', powers: ['Admin'] }] }] };
  };
  const job = createScores({ db, check, list, now: () => at });
  await job.tick();
  assert.deepEqual(job.read().tokens.map((t) => [t.symbol, t.status, t.powers]), [['A', 'seen', ['Owner']], ['B', null, undefined]]);
  status = 'unfinished';
  at = 31 * 60_000;
  await job.tick();
  assert.equal(job.read().tokens[0].checkedAt, 'day 0');
});
