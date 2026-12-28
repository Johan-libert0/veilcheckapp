import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createExposure, summarise, takeCount, wallets } from '../src/exposure.js';

const address = (n) => '0x' + String(n).padStart(40, '0');
const list = { listed: '2026-01-01', exchanges: { A: [address(1), address(2)], B: [address(3)] } };
const found = { [address(1)]: ['seen', 300], [address(2)]: ['contract', 50], [address(3)]: ['unseen', 900] };
const check = async (a) => ({ address: a, status: found[a][0], usd: found[a][1], valuePartial: false });

test('the published list has valid addresses and no repeats', () => {
  const all = Object.values(wallets.exchanges).flat();
  assert.ok(all.every((a) => /^0x[0-9a-f]{40}$/.test(a)));
  assert.equal(new Set(all).size, all.length);
});

test('value is split by key state, and the exchange with the most comes first', async () => {
  const rows = await takeCount({ list, check });
  const { totals, exchanges } = summarise(rows);
  assert.deepEqual(totals, { seen: { usd: 300, wallets: 1 }, unseen: { usd: 900, wallets: 1 }, contract: { usd: 50, wallets: 1 } });
  assert.deepEqual(exchanges.map((e) => e.name), ['B', 'A']);
  assert.equal(exchanges[1].seen.usd, 300);
});

test('a wallet that was only partly read is tried again, then nothing is returned', async () => {
  let tries = 0;
  const flaky = async (a) => (a === address(2) && ++tries < 4 ? { ...(await check(a)), valuePartial: true } : check(a));
  assert.equal((await takeCount({ list, check: flaky, pauseMs: 1 })).length, 3);
  const broken = async (a) => ({ ...(await check(a)), valuePartial: a === address(2) });
  assert.equal(await takeCount({ list, check: broken, pauseMs: 1 }), null);
});

test('one count is saved a day, and a failed one waits before trying again', async () => {
  const db = openDb(':memory:');
  let now = new Date('2026-01-01T05:00:00Z');
  let calls = 0;
  let down = false;
  const index = createExposure({
    db, list, now: () => now, pauseMs: 1,
    check: async (a) => {
      calls++;
      if (down) throw new Error('down');
      return check(a);
    },
  });
  assert.equal(index.read().ready, false);
  await index.tick();
  await index.tick();
  assert.equal(calls, 3);
  assert.equal(index.read().day, '2026-01-01');

  down = true;
  now = new Date('2026-01-02T00:01:00Z');
  await index.tick();
  const after = calls;
  await index.tick(); // too soon
  assert.equal(calls, after);
  assert.equal(index.read().day, '2026-01-01'); // the last full count stays up

  down = false;
  now = new Date('2026-01-02T00:40:00Z');
  await index.tick();
  assert.deepEqual(index.read().history, [{ day: '2026-01-01', usd: 300 }, { day: '2026-01-02', usd: 300 }]);
  assert.equal(index.read().wallets.length, 3);
  db.close();
});
