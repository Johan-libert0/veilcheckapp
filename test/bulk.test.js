import test from 'node:test';
import assert from 'node:assert/strict';
import { checkMany, oncePerDay, parseAddresses } from '../src/bulk.js';
import { createSigner } from '../src/signer.js';
import { verifyReport } from '../src/verify.js';

const address = (n) => '0x' + String(n).padStart(40, '0');
const seen = (a) => ({ address: a, status: 'seen', score: 60, usd: 0, valuePartial: false, checkedAt: '2026-01-01T00:00:00.000Z', chains: [] });

test('pasted lists are split, repeats removed and bad lines reported', () => {
  const a = '0x' + 'ab'.repeat(20);
  const { addresses, bad } = parseAddresses(` ${a}\r\n${a.toUpperCase().replace('0X', '0x')}, ${address(1)};oops\n0x12 `);
  assert.deepEqual(addresses, [a, address(1)]);
  assert.deepEqual(bad, ['oops', '0x12']);
});

test('results keep their order, and one failing wallet is retried without stopping the rest', async () => {
  const tries = {};
  const check = async (a) => {
    tries[a] = (tries[a] ?? 0) + 1;
    await new Promise((r) => setTimeout(r, a === address(0) ? 20 : 1));
    if (a === address(2) || (a === address(3) && tries[a] === 1)) throw new Error('down');
    return seen(a);
  };
  const list = [0, 1, 2, 3, 4].map(address);
  const results = await checkMany(list, check);
  assert.deepEqual(results.map((r) => r.address), list);
  assert.deepEqual(results.map((r) => r.status), ['seen', 'seen', 'unknown', 'seen', 'seen']);
  assert.equal(tries[address(2)], 2);
});

test('a check stops when the visitor leaves', async () => {
  let calls = 0;
  await checkMany([...Array(20)].map((_, i) => address(i)), async (a) => (calls++, seen(a)), { stopped: () => calls >= 3 });
  assert.ok(calls <= 5, `${calls} calls`);
});

test('one bulk check a day, returned if it did not finish', () => {
  let day = '2026-01-01';
  const limit = oncePerDay(() => day);
  assert.equal(limit.take('a'), true);
  assert.equal(limit.take('a'), false);
  assert.equal(limit.take('b'), true);
  limit.giveBack('a');
  assert.equal(limit.take('a'), true);
  day = '2026-01-02';
  assert.equal(limit.take('b'), true);
});

test('a bulk report verifies, and changing one wallet breaks it', async () => {
  const signer = createSigner({ seedHex: '11'.repeat(32) });
  const file = await signer.signMany([seen(address(1)), seen(address(2))]);
  assert.equal(verifyReport(file, signer.key).report.wallets.length, 2);
  assert.equal(verifyReport({ ...file, payload: file.payload.replace('"score":60', '"score":5') }, signer.key).reason, 'signature');
});
