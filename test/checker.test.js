import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, checkWallet, formatAmount, isAddress, rpc, valuePoints } from '../src/checker.js';

const PRICES = { USD: 1, ETH: 3000, BTC: 100_000 };
const wallet = (o = {}) => ({ ok: true, kind: 'wallet', delegated: false, sent: 0, eth: 0, tokens: [], tokensOk: true, ...o });

test('accepts only full hex addresses', () => {
  assert.ok(isAddress('0x' + 'aB'.repeat(20)));
  for (const bad of ['', '0x123', 'name.eth', '0x' + 'z'.repeat(40), null, undefined]) assert.ok(!isAddress(bad));
});

test('a transaction on one chain reveals the key everywhere', () => {
  const r = assess([wallet({ eth: 2 }), wallet({ sent: 1 })], PRICES);
  assert.equal(r.status, 'seen');
  assert.equal(r.usd, 6000);
  assert.equal(r.score, 90);
});

test('tokens count towards value', () => {
  const tokens = [{ symbol: 'USDC', asset: 'USD', amount: 500 }, { symbol: 'WBTC', asset: 'BTC', amount: 0.3 }];
  const r = assess([wallet({ sent: 1, tokens })], PRICES);
  assert.equal(r.usd, 30_500);
  assert.equal(r.score, 100);
});

test('missing prices are flagged, not hidden', () => {
  const r = assess([wallet({ sent: 1, eth: 50 })], null);
  assert.equal(r.valuePartial, true);
  assert.equal(r.score, 60);
});

test('a delegated wallet counts as seen', () => {
  assert.equal(assess([wallet({ delegated: true })], PRICES).status, 'seen');
});

test('a wallet that never sent is unseen, whatever it holds', () => {
  const r = assess([wallet({ eth: 50 }), wallet()], PRICES);
  assert.equal(r.status, 'unseen');
  assert.equal(r.score, 5);
});

test('never reports unseen when a network failed', () => {
  const r = assess([wallet(), { ok: false }], PRICES);
  assert.equal(r.status, 'unknown');
  assert.equal(r.score, null);
});

test('contracts get no score', () => {
  assert.equal(assess([wallet({ kind: 'contract', sent: 1 }), wallet()], PRICES).status, 'contract');
});

test('value bands and formatting', () => {
  assert.deepEqual([0, 0.5, 1, 250, 2500, 25000].map(valuePoints), [0, 0, 10, 20, 30, 40]);
  assert.deepEqual([0, 0.00001, 0.5, 1234].map(formatAmount), ['0', '<0.0001', '0.5', '1,234']);
});

test('falls back to the next connection when one fails', async () => {
  const tried = [];
  const fake = async (url) => {
    tried.push(url);
    if (url === 'a') throw new Error('down');
    if (url === 'b') return new Response('<html>', { status: 200 });
    return Response.json({ result: '0x1' });
  };
  assert.equal(await rpc(['a', 'b', 'c'], 'x', [], fake), '0x1');
  assert.deepEqual(tried, ['a', 'b', 'c']);
  await assert.rejects(rpc(['a'], 'x', [], fake));
});

test('results can be sent as JSON', async () => {
  const read = async (c) => ({ id: c.id, name: c.name, ...wallet({ eth: 1, sent: 2 }) });
  const r = JSON.parse(JSON.stringify(await checkWallet('0x' + '0'.repeat(40), { read, prices: async () => PRICES })));
  assert.equal(r.chains[0].eth, '1');
  assert.equal(r.chains[0].seen, true);
});
