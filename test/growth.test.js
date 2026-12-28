// The Bitcoin check, API keys, key alerts, and the token proof page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createApiKeys } from '../src/api-keys.js';
import { checkBitcoin, readBitcoinAddress } from '../src/bitcoin.js';
import { openDb } from '../src/db.js';
import { buildProof, parseProof } from '../src/proof.js';
import { createPush, isEndpoint } from '../src/push.js';
import { createWatch, tokenState } from '../src/watch.js';

/* Bitcoin. These are the published examples from BIP-173, BIP-350, BIP-84, BIP-49 and BIP-86. */
const SEGWIT = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const LEGACY = '1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH'; // the same key
const NESTED = '3JvL6Ymt8MVWiCNHC7oWU6nLeHNJKLZGLN'; // the same key again
const TAPROOT = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';

test('Bitcoin addresses are recognised, and mistyped ones refused', () => {
  assert.deepEqual(readBitcoinAddress(SEGWIT), { address: SEGWIT, type: 'segwit', twins: [LEGACY, NESTED] });
  assert.deepEqual(readBitcoinAddress(LEGACY), { address: LEGACY, type: 'legacy', twins: [SEGWIT, NESTED] });
  assert.equal(readBitcoinAddress(SEGWIT.toUpperCase()).address, SEGWIT);
  assert.equal(readBitcoinAddress(NESTED).type, 'script');
  assert.equal(readBitcoinAddress(TAPROOT).type, 'taproot');
  assert.equal(readBitcoinAddress('1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa').type, 'legacy');
  assert.equal(readBitcoinAddress('1111111111111111111114oLvT2').type, 'legacy'); // starts with many zeros
  for (const bad of [SEGWIT.slice(0, -1) + '5', LEGACY.slice(0, -1) + 'J', TAPROOT.replace('p5', 'q5'), 'tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx', 'Bc1' + SEGWIT.slice(3), '0x' + '1'.repeat(40), '', null, 'bc1' + 'q'.repeat(80)]) assert.equal(readBitcoinAddress(bad), null, String(bad));
});

const explorer = (spends, funds = 0) => async (url) => {
  const address = url.split('/').pop();
  if (spends[address] === null) throw new Error('down');
  return { ok: true, json: async () => ({ chain_stats: { funded_txo_sum: funds, spent_txo_sum: 0, spent_txo_count: spends[address] ?? 0 }, mempool_stats: { spent_txo_count: 0 } }) };
};
const prices = async () => ({ USD: 1, ETH: 1000, BTC: 50_000 });

test('a Bitcoin key is seen after a spend, from the same key elsewhere, or from the start with Taproot', async () => {
  const check = (address, spends, funds) => checkBitcoin(address, { fetchFn: explorer(spends, funds), prices });
  assert.deepEqual((({ status, score }) => [status, score])(await check(SEGWIT, {})), ['unseen', 5]);
  assert.deepEqual((({ status, score, why }) => [status, score, why])(await check(SEGWIT, { [SEGWIT]: 1 }, 1e8)), ['seen', 100, 'spent']);
  const twin = await check(SEGWIT, { [LEGACY]: 2 });
  assert.deepEqual([twin.status, twin.why, twin.seenAt], ['seen', 'twin', [LEGACY]]);
  assert.equal((await check(TAPROOT, {})).status, 'seen');
  assert.equal((await check(SEGWIT, { [LEGACY]: null })).status, 'unknown'); // never called unseen on a gap
  await assert.rejects(check(SEGWIT, { [SEGWIT]: null }));
});

/* API keys */
test('API keys belong to one wallet, can be replaced, and run out', () => {
  let now = Date.parse('2027-01-01');
  const make = (secret, db = openDb(':memory:')) => createApiKeys({ secret, db, now: () => now });
  const keys = make('secret');
  const wallet = '0x' + 'ab'.repeat(20);
  const { key } = keys.make(wallet);
  assert.equal(keys.who(key), wallet);
  assert.equal(make('secret').who(key), wallet); // still works if the database is lost
  assert.equal(make('other').who(key), null);
  const at = 10;
  assert.equal(keys.who(key.slice(0, at) + (key[at] === 'A' ? 'B' : 'A') + key.slice(at + 1)), null);
  assert.equal(keys.who('vc_nope'), null);
  const next = keys.make(wallet).key;
  assert.equal(keys.who(key), null);
  assert.equal(keys.who(next), wallet);
  now += 91 * 86_400_000;
  assert.equal(keys.who(next), null);
});

/* Alerts */
test('alerts only go to real push services, with a signature they can check', async () => {
  for (const good of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x', 'https://web.push.apple.com/x']) assert.ok(isEndpoint(good), good);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://fcm.googleapis.com:8443/x', 'https://a@web.push.apple.com/x', 'https://127.0.0.1/', 'https://evil.com/?x=.notify.windows.com', 'x', null]) assert.ok(!isEndpoint(bad), String(bad));

  const sent = [];
  let status = 201;
  const push = createPush({ seed: Buffer.alloc(48, 7), contact: 'https://example.com', fetchFn: async (url, o) => (sent.push(o), { ok: status < 300, status }) });
  assert.equal(createPush({ seed: Buffer.alloc(48, 7), contact: 'x' }).key, push.key);
  assert.equal(await push.send('https://web.push.apple.com/x'), 'sent');
  const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(sent[0].headers.authorization);
  const [head, body, signature] = token.split('.');
  assert.equal(JSON.parse(Buffer.from(body, 'base64url')).aud, 'https://web.push.apple.com');
  const raw = Buffer.from(key, 'base64url');
  const jwk = { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') };
  assert.ok(verify('sha256', Buffer.from(`${head}.${body}`), { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url')));
  assert.equal(sent[0].body, undefined); // nothing about what is watched
  status = 410;
  assert.equal(await push.send('https://web.push.apple.com/x'), 'gone');
  status = 500;
  await assert.rejects(push.send('https://web.push.apple.com/x'));
});

test('an alert is sent once for a change, never for a gap, and tried again if it fails', async () => {
  const db = openDb(':memory:');
  let state = 'unseen';
  let answer = 'sent';
  let limit = 25;
  const sent = [];
  const watch = createWatch({
    db, limitFor: async () => limit, log: { error() {} },
    look: async ({ address }) => (address === 'b' ? 'unseen' : state),
    push: { send: async (e) => { if (answer === 'fail') throw new Error('down'); sent.push(e); return answer; } },
  });
  const item = (address, s = 'unseen') => ({ kind: 'wallet', address, state: s });
  db.putAlert('one', [item('b'), item('a')], null, Date.now());
  await watch.sweep();
  state = null; // no answer
  await watch.sweep();
  assert.equal(sent.length, 0);
  state = 'seen';
  limit = 1; // the holder sold: only the first address is still watched
  await watch.sweep();
  assert.equal(sent.length, 0);
  limit = 25;
  answer = 'fail';
  await watch.sweep();
  answer = 'sent';
  await watch.sweep();
  await watch.sweep();
  assert.deepEqual(sent, ['one']);

  db.putAlert('new', [item('a', null)], null, Date.now()); // the first look only learns the state
  await watch.sweep();
  assert.equal(sent.length, 1);
  assert.equal(db.alerts().find((a) => a.endpoint === 'new').items[0].state, 'seen');

  state = 'contract';
  answer = 'gone';
  await watch.sweep();
  assert.equal(db.alertCount(), 0);
  db.putAlert('old', [item('a')], null, Date.now() - 91 * 86_400_000);
  await watch.sweep();
  assert.equal(db.alertCount(), 0);
});

test('a token’s state changes with its control, not with the order of the answer', () => {
  const holder = (address, status = 'unseen') => ({ address, status, powers: ['Owner', 'Admin'] });
  const result = (holders, o = {}) => ({ found: 'token', silent: [], tokens: [{ id: 'robinhood', status: 'unseen', upgradeable: false, partial: false, holders, ...o }] });
  const first = tokenState(result([holder('0x1'), holder('0x2')]));
  assert.match(first, /^unseen:[0-9a-f]{16}$/);
  assert.equal(tokenState(result([holder('0x2'), holder('0x1')])), first);
  assert.notEqual(tokenState(result([holder('0x3'), holder('0x1')])), first);
  assert.equal(tokenState(result([], { partial: true })), null);
  assert.equal(tokenState({ ...result([]), silent: ['Robinhood Chain'] }), null);
});

/* Token proof */
test('the proof page never guesses, and the published file can be read', async () => {
  const empty = parseProof(await readFile(new URL('../content/token-proof.json', import.meta.url), 'utf8'));
  assert.ok(empty.wallets.length > 0);
  const wallet = '0x' + '12'.repeat(20);
  const read = async () => JSON.stringify({ supply: '1,000', wallets: [{ name: 'Team', address: wallet, share: '10%' }, { name: 'Bad', address: '0x1' }], liquidity: { link: 'javascript:alert(1)' } });
  const network = { id: 'robinhood', name: 'Robinhood Chain', explorer: 'https://x' };
  const token = { address: '0xT', symbol: 'V', supply: async () => 1000n, balance: async () => 125n, format: String };
  const check = async () => ({ tokens: [{ id: 'robinhood', status: 'none', score: 5, upgradeable: false }] });
  const keyOf = async () => ({ status: 'unseen' });
  const live = await buildProof({ read, token, network, check, keyOf });
  assert.deepEqual([live.wallets[0].holds, live.wallets[0].percent, live.wallets[0].key], ['125', 12.5, 'unseen']);
  assert.equal(live.wallets[1].address, null);
  assert.equal(live.liquidity.link, null);
  assert.equal(live.control.score, 5);
  const down = async () => { throw new Error('down'); };
  const silent = await buildProof({ read, token: { ...token, supply: down, balance: down }, network, check: down, keyOf: down });
  assert.deepEqual([silent.token.supply, silent.wallets[0].holds, silent.wallets[0].percent, silent.wallets[0].key, silent.control], [null, null, null, null, null]);
  const before = await buildProof({ read, token: null, network, check: down, keyOf });
  assert.deepEqual([before.token, before.wallets[0].holds, before.wallets[0].key], [null, null, 'unseen']);
});
