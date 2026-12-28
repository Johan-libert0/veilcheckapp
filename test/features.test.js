import test from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { CHAINS } from '../src/checker.js';
import { openDb } from '../src/db.js';
import { AiUnavailable, createExplainer } from '../src/explain.js';
import { createSigner } from '../src/signer.js';
import { ML_DSA, SLH_DSA, verifyReport } from '../src/verify.js';

const ADDRESS = '0x' + 'ab'.repeat(20);
const result = (o = {}) => ({
  address: ADDRESS, status: 'seen', score: 70, usd: 12, partial: false, valuePartial: false, checkedAt: '2026-01-01T00:00:00.000Z',
  chains: CHAINS.map((c) => ({ id: c.id, name: c.name, ok: true, kind: 'wallet', seen: true, sent: 3, eth: '0', tokens: [] })),
  ...o,
});

/* Signed reports */
test('a signed report verifies, and any change breaks it', async () => {
  const signer = createSigner({ seedHex: '11'.repeat(32) });
  const file = await signer.sign(result());
  assert.equal(verifyReport(file, signer.key).report.score, 70);
  assert.equal(verifyReport({ ...file, payload: file.payload.replace('70', '10') }, signer.key).reason, 'signature');
  // Both signatures must be there, and both must be right.
  const other = await signer.sign(result({ score: 10 }));
  for (const name of [ML_DSA, SLH_DSA]) {
    for (const bad of ['not base64!', other.signatures[name]]) assert.equal(verifyReport({ ...file, signatures: { ...file.signatures, [name]: bad } }, signer.key).reason, 'signature');
    assert.equal(verifyReport({ ...file, signatures: { [name]: file.signatures[name] } }, signer.key).reason, 'format');
  }
  assert.equal(verifyReport(file, createSigner({ seedHex: '22'.repeat(32) }).key).reason, 'key');
  for (const junk of [null, {}, [], 'x']) assert.equal(verifyReport(junk, signer.key).reason, 'format');
});

test('the same seed gives the same key, and a bad seed is refused', () => {
  assert.equal(createSigner({ seedHex: '11'.repeat(32) }).key.keyId, createSigner({ seedHex: '11'.repeat(32) }).key.keyId);
  assert.equal(createSigner({ seedHex: Buffer.alloc(32, 0x11).toString('base64') }).key.keyId, createSigner({ seedHex: '11'.repeat(32) }).key.keyId);
  for (const bad of ['nope', Buffer.alloc(31, 1).toString('base64'), '1'.repeat(63)]) assert.throws(() => createSigner({ seedHex: bad }));
});

/* AI */
const answer = (o = {}) => ({
  model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Fine.' }],
  usage: { input_tokens: 1000, output_tokens: 100 }, ...o,
});
function ai(respond, dailyUsd = 1) {
  const db = openDb(':memory:');
  const calls = [];
  const client = { beta: { messages: { create: async (p) => (calls.push(p), respond(p)) } } };
  return { db, calls, explain: createExplainer({ db, model: 'claude-opus-5-5', dailyUsd, client }) };
}
const day = () => new Date().toISOString().slice(0, 10);

test('AI never receives the address, records real cost, and reuses answers', async () => {
  const { db, calls, explain } = ai(() => answer());
  assert.equal(await explain(result()), 'Fine.');
  assert.equal(await explain(result()), 'Fine.');
  assert.equal(calls.length, 1);
  assert.ok(!JSON.stringify(calls).toLowerCase().includes(ADDRESS));
  assert.ok(Math.abs(db.spentOn(day()) - 0.006) < 1e-9);
});

test('AI stops at the daily limit without calling out', async () => {
  const { calls, explain } = ai(() => answer(), 0.05);
  await assert.rejects(explain(result()), AiUnavailable);
  assert.equal(calls.length, 0);
});

test('a burst of visitors cannot overshoot the limit', async () => {
  const { calls, explain } = ai(async () => (await new Promise((r) => setTimeout(r, 5)), answer()), 0.3);
  await Promise.allSettled([...Array(20)].map((_, i) => explain(result(), `question ${i}`)));
  assert.ok(calls.length <= 2, `${calls.length} calls`);
});

test('AI refusals and failures become a friendly message', async () => {
  await assert.rejects(ai(() => answer({ stop_reason: 'refusal', content: [] })).explain(result()), AiUnavailable);
  const error = console.error;
  console.error = () => {};
  const failed = ai(() => { throw Anthropic.APIError.generate(401, { error: { message: 'bad key' } }, 'bad key', new Headers()); });
  await assert.rejects(failed.explain(result()), AiUnavailable);
  console.error = error;
  assert.equal(failed.db.spentOn(day()), 0);
});
