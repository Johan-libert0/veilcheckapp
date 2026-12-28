import test from 'node:test';
import assert from 'node:assert/strict';
import { createActivity, TOPICS, topicOf } from '../src/activity.js';
import { createApprovals, given, PERMIT2 } from '../src/approvals.js';
import { amountText, askAll, word, words } from '../src/calls.js';
import { createSendCheck, lookalike, mistyped, withCheck } from '../src/send-check.js';
import { CHAINS } from '../src/checker.js';

const ME = '0x' + 'a1'.repeat(20);
const TOKEN = '0x' + '77'.repeat(20);
const APP = '0x' + 'b2'.repeat(20);
const PERSON = '0x' + 'c3'.repeat(20);
const free = { count: async () => {}, search: async () => {} };
const log = (block, topics, address = TOKEN, tx = `0x${block}`) => ({ address, topics, data: '0x', blockNumber: `0x${block.toString(16)}`, logIndex: '0x0', transactionHash: tx });

// A small pretend network: the blocks where the wallet sent something, and the logs there
function network({ head = 1_000_000, sentAt, logs = [], fail = () => false }) {
  const asked = { counts: 0, searches: [] };
  const call = async (urls, method, params) => {
    if (fail(method, params)) throw new Error('busy');
    if (method === 'eth_blockNumber') return `0x${(net.head ?? head).toString(16)}`;
    if (method === 'eth_getTransactionCount') return asked.counts++, `0x${sentAt.filter((b) => b <= Number(params[1])).length.toString(16)}`;
    if (method === 'eth_getLogs') {
      const [from, to] = [Number(params[0].fromBlock), Number(params[0].toBlock)];
      asked.searches.push([from, to]);
      return logs.filter((l) => Number(l.blockNumber) >= from && Number(l.blockNumber) <= to);
    }
    throw new Error(method);
  };
  const net = { asked, call, head };
  return net;
}

test('the history search reads only the stretches where a wallet was active, and misses none', async () => {
  const sentAt = [5, 30_000, 412_345, 412_346, 999_970];
  const logs = sentAt.map((b) => log(b, [TOPICS.approval, topicOf(ME), topicOf(APP)]));
  const net = network({ sentAt, logs });
  const activity = createActivity({ call: net.call, window: 1000, pace: free });
  const r = await activity.scan(ME);
  assert.deepEqual(r.logs.map((l) => l.block), sentAt);
  assert.equal(r.since, null);
  assert.ok(net.asked.searches.length <= 10, `${net.asked.searches.length} searches`);
  assert.ok(net.asked.searches.every(([a, b]) => b - a < 1000));
  // Asking again only reads what's new
  sentAt.push(1_000_050);
  logs.push(log(1_000_050, [TOPICS.approval, topicOf(ME), topicOf(PERSON)]));
  net.head = 1_000_100;
  net.asked.searches.length = 0;
  assert.equal((await activity.scan(ME)).logs.length, 6);
  assert.ok(net.asked.searches.every(([a]) => a > 999_970));
});

test('a history with gaps says how far back it is certain', async () => {
  const sentAt = Array.from({ length: 60 }, (_, i) => 10_000 + i * 16_000);
  const busy = await createActivity({ call: network({ sentAt }).call, window: 1000, most: 20, pace: free }).scan(ME);
  assert.ok(busy.since > 500_000 && busy.since < 1_000_000);
  const turnedAway = network({ sentAt: [100, 700_500], fail: (method, [p]) => method === 'eth_getLogs' && Number(p.fromBlock) > 600_000 });
  assert.ok((await createActivity({ call: turnedAway.call, window: 1000, pace: free }).scan(ME)).since >= 700_500);
});

test('approvals are listed once each, newest first, with every kind told apart', () => {
  const found = given([
    log(1, [TOPICS.approval, topicOf(ME), topicOf(APP)]),
    log(2, [TOPICS.approval, topicOf(ME), topicOf(PERSON)]),
    log(3, [TOPICS.approval, topicOf(ME), topicOf(APP)]),
    log(4, [TOPICS.forAll, topicOf(ME), topicOf(APP)]),
    log(5, [TOPICS.approval, topicOf(ME), topicOf(APP), `0x${word(7)}`]),
    log(6, [TOPICS.approval, topicOf(ME), topicOf('0x' + '0'.repeat(40)), `0x${word(7)}`]), // cleared again
    log(7, [TOPICS.permit2Permit, topicOf(ME), topicOf(TOKEN), topicOf(APP)], PERMIT2),
    log(8, [TOPICS.permit2Permit, topicOf(ME), topicOf(TOKEN), topicOf(APP)], TOKEN), // a fake Permit2
    log(9, [TOPICS.transfer, topicOf(ME), topicOf(APP)]),
  ].map((l) => ({ ...l, block: Number(l.blockNumber), tx: l.transactionHash })));
  assert.deepEqual(found.map((a) => [a.kind, a.spender, a.block]), [['permit2', APP, 7], ['collection', APP, 4], ['token', APP, 3], ['token', PERSON, 2]]);
});

const text = (s) => `0x${word(32)}${word(s.length)}${Buffer.from(s).toString('hex').padEnd(64, '0')}`;
test('only approvals that still stand are shown, and a personal wallet comes first', async () => {
  const logs = [log(1, [TOPICS.approval, topicOf(ME), topicOf(APP)]), log(2, [TOPICS.approval, topicOf(ME), topicOf(PERSON)]), log(3, [TOPICS.approval, topicOf(ME), topicOf('0x' + 'd4'.repeat(20))])].map((l) => ({ ...l, block: Number(l.blockNumber), tx: l.transactionHash }));
  const all = async (calls) => calls.map(({ data }) => {
    if (data.startsWith('0xdd62ed3e')) return `0x${data.endsWith('b2'.repeat(20)) ? 'f'.repeat(64) : data.endsWith('c3'.repeat(20)) ? word(1_500_000) : word(0)}`;
    if (data === '0x95d89b41') return text('USDG');
    if (data === '0x06fdde03') return text('Global Dollar');
    if (data === '0x313ce567') return `0x${word(6)}`;
    return `0x${word(2_000_000)}`;
  });
  const call = async (urls, method, [p]) => (method === 'eth_getCode' ? (p === APP ? '0x6001' : '0x') : method === 'eth_getTransactionByHash' ? { from: p === '0x1' ? ME : PERSON, blockNumber: '0x1' } : { timestamp: '0x5' });
  const read = (scan) => createApprovals({ activity: { scan: async () => scan }, all, call, names: () => new Map([[APP, 'An app']]) }).read(ME);
  const r = await read({ sent: 3, logs, since: null });
  assert.deepEqual(r.approvals.map((a) => [a.spender, a.amount, a.person, a.own, a.spenderName]), [[PERSON, '1.5', true, false, null], [APP, 'unlimited', false, true, 'An app']]);
  assert.equal(r.approvals[0].held, '2');
  assert.equal(r.from, null);
  assert.equal((await read({ sent: 3, logs: [], since: 9 })).from, '1970-01-01T00:00:05.000Z');
});

test('many questions go out in one request and come back in order', async () => {
  const answers = [`0x${word(5)}`, null, text('Hi')];
  const read = async ({ data }) => {
    assert.ok(data.startsWith('0x82ad56cb'));
    const items = answers.map((a) => word(a ? 1 : 0) + word(64) + word(a ? (a.length - 2) / 2 : 0) + (a ? a.slice(2) : ''));
    let at = items.length * 32;
    return `0x${word(32)}${word(items.length)}${items.map((i) => { const p = word(at); at += i.length / 2; return p; }).join('')}${items.join('')}`;
  };
  const got = await askAll(answers.map(() => ({ to: TOKEN, data: '0x313ce567' })), { read });
  assert.deepEqual(got, answers);
  assert.equal(words(got[2]), 'Hi');
  assert.equal(words(`0x${Buffer.from('MKR').toString('hex').padEnd(64, '0')}`), 'MKR');
  assert.deepEqual([[0n, 18], [1n, 18], [1_234_567n, 6], [5n * 10n ** 17n, 18], [12_345n * 10n ** 18n, 18]].map(([n, d]) => amountText(n, d)), ['0', '<0.0001', '1.23', '0.5', '12,345']);
});

/* Sending */
test('typing mistakes and lookalikes are told apart from good addresses', () => {
  const good = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  assert.equal(withCheck(good.toLowerCase()), good);
  assert.equal(mistyped(good), false);
  assert.equal(mistyped(good.toLowerCase()), false);
  assert.equal(mistyped(good.replace('5aA', '5AA')), true);
  assert.equal(lookalike(good, good.toLowerCase()), false);
  assert.equal(lookalike(good, `0x5aae${'0'.repeat(32)}beed`), false);
  assert.equal(lookalike(good, `0x5aae${'0'.repeat(32)}eaed`), true);
  assert.equal(lookalike(ME, APP), false);
});

const look = (o = {}) => async () => ({ status: 'seen', chains: CHAINS.map((c) => ({ id: c.id, ok: true, kind: 'wallet', sent: 0, eth: '0', ...(c.id === 'robinhood' && o) })) });
const none = async (calls) => calls.map(() => null);
test('an address is checked for what would lose money', async () => {
  const tones = async (to, from, options) => (await createSendCheck({ activity: {}, all: none, look: look(), ...options }).check({ to, from })).findings.map((f) => f.tone);
  assert.deepEqual(await tones(`0x${'0'.repeat(40)}`), ['stop']);
  assert.deepEqual(await tones(ME, ME), ['stop']);
  assert.deepEqual(await tones(APP), ['warn']); // never used
  assert.deepEqual(await tones(APP, null, { look: look({ sent: 4 }) }), ['good']);
  assert.deepEqual(await tones(APP, null, { look: look({ kind: 'contract' }) }), ['warn']);
  assert.deepEqual(await tones(APP, null, { look: look({ kind: 'contract' }), all: async (calls) => calls.map(() => `0x${word(6)}`) }), ['stop']);
  assert.deepEqual(await tones(APP, null, { look: look({ ok: false }) }), ['warn']);
  assert.deepEqual(await tones(APP, ME, { look: async (a) => (a === ME ? { status: 'unseen', chains: [] } : look({ sent: 4 })()) }), ['good', 'warn']);
});

test('a lookalike only counts beside an address the wallet really sent to', async () => {
  const twin = `0xb2b2${'0'.repeat(32)}b2b2`;
  const history = (from, since = null) => createSendCheck({
    activity: { scan: async () => ({ logs: [{ topics: [TOPICS.transfer, topicOf(ME), topicOf(APP)], tx: '0x1' }], since }) },
    call: async () => ({ from }),
  }).history;
  const tone = async (h, to) => (await h({ to, from: ME })).findings[0].tone;
  assert.equal(await tone(history(ME), APP), 'good');
  assert.equal(await tone(history(ME), twin), 'stop');
  assert.equal(await tone(history(PERSON), APP), 'plain'); // a transfer somebody else made up
  assert.equal(await tone(history(PERSON), twin), 'plain');
  assert.equal(await tone(history(ME, 5), PERSON), 'warn');
});
