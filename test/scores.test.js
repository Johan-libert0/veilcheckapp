import test from 'node:test';
import assert from 'node:assert/strict';
import { drawBadge } from '../src/badge.js';
import { openDb } from '../src/db.js';
import { createScores, tokens } from '../src/project-scores.js';
import { POWERS, scoreNetwork, scoreOf } from '../src/token-score.js';
import { checkToken } from '../src/tokencheck.js';

const address = (n) => '0x' + String(n).padStart(40, '0');

test('project scores follow the published points and never pass 100', () => {
  assert.equal(scoreOf('none'), 5);
  assert.equal(scoreOf('unseen'), 10);
  assert.equal(scoreOf('maybe'), 40);
  assert.equal(scoreOf('seen', ['Owner']), 70);
  assert.equal(scoreOf('seen', ['Owner', 'Admin']), 70); // the same power under two names
  assert.equal(scoreOf('seen', ['Owner', 'Can change the code']), 85);
  assert.equal(scoreOf('seen', POWERS.map(([name]) => name)), 100);
  for (const s of ['contract', 'unclear', 'unfinished', null]) assert.equal(scoreOf(s), null);
});

test('a key behind a contract we can’t read adds no points', () => {
  const holders = [{ status: 'seen', sure: true, powers: ['Owner'] }, { status: 'seen', sure: false, powers: ['Can change the code'] }, { status: 'unseen', sure: true, powers: ['Can create tokens'] }];
  assert.equal(scoreNetwork({ status: 'seen', holders }), 70);
});

test('apps are read even though they aren’t tokens, and older saved results still get a score', async () => {
  const db = openDb(':memory:');
  const asked = [];
  const list = { listed: 'x', tokens: [{ address: address(1), symbol: 'A', name: 'A' }], apps: [{ address: address(2), symbol: 'App', name: 'Exchange' }] };
  db.keep('project-scores', { [address(1)]: { status: 'seen', powers: ['Owner'], checkedAt: 'old' } });
  const job = createScores({ db, list, check: async (a, any) => (asked.push([a, any]), any ? { checkedAt: 'new', tokens: [{ status: 'none', holders: [] }] } : null) });
  assert.equal(job.read().tokens[0].score, 70);
  await job.tick();
  assert.deepEqual(asked, [[address(1), false], [address(2), true]]);
  assert.equal(job.read().apps[0].score, 5);

  const askFn = async (_, method) => (method === 'eth_getCode' ? '0x60' : method === 'eth_getStorageAt' ? '0x0' : null);
  const chains = [{ id: 'one', name: 'One', rpcs: ['one'] }];
  assert.equal((await checkToken(address(3), { askFn, chains })).found, 'contract');
  assert.equal((await checkToken(address(3), { askFn, chains, any: true })).tokens[0].status, 'unclear');
});

test('the app list has valid addresses and no repeats', () => {
  const all = [...tokens.tokens, ...tokens.apps].map((t) => t.address.toLowerCase());
  assert.ok(all.every((a) => /^0x[0-9a-f]{40}$/.test(a)));
  assert.equal(new Set(all).size, all.length);
});

test('a badge can’t carry someone else’s code, and says when it isn’t ready', () => {
  const svg = drawBadge({ symbol: '<script>"&', status: 'seen', score: 85, checkedAt: '2026-12-20T00:00:00Z' });
  assert.ok(!svg.includes('<script') && svg.includes('85/100') && svg.includes('20 Dec 2026'));
  assert.ok(drawBadge({ status: 'waiting' }).includes('Not checked yet'));
  assert.ok(drawBadge({ symbol: 'X'.repeat(200), status: 'none', score: 5 }).includes(`${'X'.repeat(13)}…`));
});

test('finished checks are counted from a fixed day, without addresses', () => {
  const db = openDb(':memory:');
  assert.equal(db.checks().total, 0);
  db.countCheck();
  db.countCheck();
  assert.deepEqual(db.checks(), { total: 2, since: new Date().toISOString().slice(0, 10) });
});
