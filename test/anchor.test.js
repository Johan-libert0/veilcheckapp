import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAnchors } from '../src/anchor.js';
import { createSigner } from '../src/signer.js';
import { findRecord, fingerprint, fromBase64, readProof, toBase64, toHex } from '../src/verify.js';

// OpenTimestamps' own example. After a 33-byte header come the file's fingerprint and the proof.
const example = new Uint8Array(readFileSync(new URL('hello-world.txt.ots', import.meta.url)));
const digest = example.slice(33, 65);
const proof = example.slice(65);
// The real Bitcoin block it was recorded in.
const BLOCK = { merkleRoot: '8a1b66ecb7cbd07d8139a7e7d7f2c41aab1f5009b8364aaf61d03ad245e47e00', time: 1432827678 };
const ALICE = 'https://alice.btc.calendar.opentimestamps.org';

const pending = (uri) => {
  const body = [uri.length, ...Buffer.from(uri)];
  return Uint8Array.from([0xf0, 2, 7, 7, 0x08, 0x00, ...Buffer.from('83dfe30d2ef90c8e', 'hex'), body.length, ...body]);
};

test('a real proof leads to its real Bitcoin block', () => {
  const [end] = readProof(proof, digest);
  assert.deepEqual([end.type, end.height, toHex(end.message.slice().reverse())], ['bitcoin', 358391, BLOCK.merkleRoot]);
});

test('damaged proofs are refused instead of hanging or crashing', () => {
  for (let i = 0; i < proof.length; i += 7) assert.throws(() => readProof(proof.slice(0, i), digest));
  assert.throws(() => readProof(new Uint8Array(30_000), digest));
  assert.throws(() => readProof(new Uint8Array(5000).fill(0xff), digest));
  assert.throws(() => readProof(Uint8Array.from([0xf0, 255, 255, 255, 255, 255, 255, 255]), digest));
});

test('a report is followed from waiting to confirmed, and a wrong block is caught', async () => {
  const file = { payload: 'a report', timestamps: [toBase64(pending(ALICE))] };
  const asked = [];
  const later = { look: async (...a) => (asked.push(a), null), block: async () => BLOCK };
  assert.equal((await findRecord(file, later)).state, 'waiting');
  assert.equal(asked[0][0], ALICE);

  // The calendar's answer: this fingerprint itself, stored in block 5.
  const rest = toBase64(Uint8Array.from([0x00, ...Buffer.from('0588960d73d71901', 'hex'), 1, 5]));
  const merkleRoot = toHex(Uint8Array.from(Buffer.from(asked[0][1], 'hex')).reverse());
  const found = await findRecord(file, { look: async () => rest, block: async (h) => ({ merkleRoot, time: h }) });
  assert.deepEqual([found.state, found.height, found.time], ['confirmed', 5, 5]);

  // The saved proof needs no calendar any more.
  const saved = { ...file, timestamps: found.proofs };
  const alone = { look: () => assert.fail('asked the calendar'), block: async () => ({ merkleRoot, time: 5 }) };
  assert.equal((await findRecord(saved, alone)).state, 'confirmed');
  assert.equal((await findRecord({ ...saved, payload: 'another report' }, alone)).state, 'wrong');
  assert.equal((await findRecord(saved, { ...alone, block: async () => Promise.reject(new Error('down')) })).state, 'unreachable');
  assert.equal((await findRecord({ payload: 'x', timestamps: [] }, alone)).state, 'none');
  assert.equal((await findRecord({ payload: 'x', timestamps: ['!!', 5] }, alone)).state, 'wrong');
});

test('only known calendars are asked, and only their proofs are kept', async () => {
  const calls = [];
  const answer = (body, status = 200) => new Response(body, { status });
  const { stamp, look, block } = createAnchors({
    fetchFn: async (url) => {
      calls.push(url);
      if (url.startsWith('https://a.pool.opentimestamps')) return answer(pending(ALICE));
      if (url.startsWith('https://b.pool')) return answer(pending('https://evil.example'));
      if (url.includes('/timestamp/')) return answer('Not found', 404);
      throw new Error('down');
    },
  });
  assert.equal((await stamp(digest)).length, 1);
  assert.equal(await look(ALICE, 'ab'.repeat(32)), null);
  const before = calls.length;
  for (const [c, m] of [['http://127.0.0.1', 'ab'], [ALICE + '/../x', 'ab'], [ALICE, '../x'], [ALICE, '']]) await assert.rejects(look(c, m), (e) => e.bad);
  await assert.rejects(block(1.5), (e) => e.bad);
  assert.equal(calls.length, before);
  await assert.rejects(block(5), /No Bitcoin explorer/);
});

test('a fingerprint is sent again if the first try fails, and then given up on', async () => {
  let calls = 0;
  const log = { error: () => {} };
  const flaky = createAnchors({ log, fetchFn: async () => { if (++calls <= 3) throw new Error('down'); return new Response(pending(ALICE)); } });
  assert.equal((await flaky.stamp(digest)).length, 3);
  calls = 0;
  const dead = createAnchors({ log, fetchFn: async () => { calls++; throw new Error('down'); } });
  assert.deepEqual([await dead.stamp(digest), calls], [[], 6]);
});

test('a report is still signed when the record service is down', async () => {
  const r = { address: '0x1', status: 'seen', score: 60, usd: 0, valuePartial: false, checkedAt: '2026-01-01', chains: [] };
  const down = createSigner({ seedHex: '11'.repeat(32), stamp: async () => Promise.reject(new Error('down')) });
  assert.deepEqual((await down.sign(r)).timestamps, []);
  let sent;
  const up = createSigner({ seedHex: '11'.repeat(32), stamp: async (d) => ((sent = toHex(d)), ['AA==']) });
  const file = await up.sign(r);
  assert.equal(sent, toHex(fingerprint(file.payload)));
  assert.ok(fromBase64(file.timestamps[0]).length);
  assert.notEqual(file.payload, (await up.sign(r)).payload); // a random number, so fingerprints can't be guessed
});
