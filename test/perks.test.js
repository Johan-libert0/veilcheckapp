import test from 'node:test';
import assert from 'node:assert/strict';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { openDb } from '../src/db.js';
import { createSignin, signerOf } from '../src/signin.js';
import { stage } from '../src/stage.js';
import { createPrice } from '../src/price.js';
import { fromUnits, missingSettings, openToken, unitsFor } from '../src/token.js';
import { createVotes, parseVotes } from '../src/votes.js';

const address = (n) => '0x' + String(n).padStart(40, '0');
const hex = (b) => Buffer.from(b).toString('hex');
const quiet = { error() {}, log() {} };

// A throwaway wallet that signs messages the way browser wallets do.
function newWallet() {
  const secret = secp256k1.utils.randomSecretKey();
  const owner = '0x' + hex(keccak_256(secp256k1.getPublicKey(secret, false).subarray(1)).subarray(12));
  return {
    address: owner,
    sign(message) {
      const text = Buffer.from(message);
      const hash = keccak_256(Buffer.concat([Buffer.from(`\x19Ethereum Signed Message:\n${text.length}`), text]));
      const sig = secp256k1.sign(hash, secret, { prehash: false, format: 'recovered' });
      return '0x' + hex(sig.subarray(1)) + (sig[0] + 27).toString(16);
    },
  };
}

test('a signature from the web3 documentation gives the right address', () => {
  const signature = '0xb91467e570a6466aa9e9876cbcd013baba02900b8979d43fe208a4a4f339f5fd6007e74cd82e037b800186422fc2da167c747ef045e5d18a5f5d4300f8e1a0291c';
  assert.equal(signerOf('Some data', signature), '0x2c7536e3605d9c16a7a3d7b1898e529396a65c23');
  assert.equal(signerOf('Some data', '0x1234'), null);
  assert.equal(signerOf('Some data', '0x' + '00'.repeat(65)), null);
});

test('sign-in works once, only for the right wallet, and expires', () => {
  let now = Date.now();
  const signin = createSignin({ origin: 'https://example.com', now: () => now });
  const [mine, other] = [newWallet(), newWallet()];

  const first = signin.start(mine.address);
  assert.match(first.message, /^example\.com wants you to sign in/);
  assert.equal(signin.finish(first.id, other.sign(first.message)), null);
  assert.equal(signin.finish(first.id, mine.sign(first.message)), null); // a failed try uses it up

  const second = signin.start(mine.address);
  const done = signin.finish(second.id, mine.sign(second.message));
  assert.equal(done.address, mine.address);
  assert.equal(signin.finish(second.id, mine.sign(second.message)), null); // no replays
  assert.equal(signin.who(done.session), mine.address);

  const late = signin.start(mine.address);
  now += 11 * 60_000;
  assert.equal(signin.finish(late.id, mine.sign(late.message)), null);
  now += 24 * 3_600_000;
  assert.equal(signin.who(done.session), undefined);
});

test('token amounts are exact, and missing settings are named', () => {
  assert.equal(unitsFor(50, 0.05, 18), 1000n * 10n ** 18n);
  assert.equal(unitsFor(50, 0.000006, 18) / 10n ** 18n, 8_333_333n); // a brand-new token costs a tiny part of a cent
  assert.equal(unitsFor(1, 3, 0), 1n); // rounds up, never down
  assert.equal(fromUnits(1234567890000000000000n, 18), '1,234.56');
  assert.equal(fromUnits(5n, 0), '5');
  assert.equal(missingSettings({ address: '', minimumEth: 0, voteCounting: '' }).length, 3);
  assert.equal(missingSettings({ address: address(1), minimumEth: 0, voteCounting: 'wallet' }).length, 1);
  assert.deepEqual(missingSettings({ address: address(1), minimumEth: 50, voteCounting: 'tokens' }), []);
});

test('the holder minimum follows the price', async () => {
  const word = (n) => BigInt(n).toString(16).padStart(64, '0');
  const call = async (_, __, [{ data }]) =>
    '0x' + (data === '0x313ce567' ? word(6) : data === '0x95d89b41' ? word(32) + word(5) + hex(Buffer.from('<QSH>')).padEnd(64, '0') : word(999_999_999));
  let eth = 0.00003;
  const token = await openToken({ address: address(9), minimumEth: 0.03, price: async () => eth, rpcs: [], call });
  assert.equal(token.symbol, 'QSH'); // anything unsafe in the name is dropped
  assert.equal(token.minimum, '0.03 ETH');
  assert.equal(await token.least(), 1_000_000_000n);
  assert.equal((await token.balance(address(1))) >= (await token.least()), false); // one unit short
  eth = 0.00006;
  assert.equal(await token.least(), 500_000_000n);
});

test('the price comes from the first service that has it, and the last one is kept for a while', async () => {
  const a = '0x' + 'Ab'.repeat(20);
  let at = 0;
  let gecko = { data: { attributes: { address: a.toLowerCase(), price_usd: '0.02' } } };
  let dex = [];
  let asked = 0;
  const price = createPrice({ address: a, now: () => at, fetchFn: async (url) => (asked++, { ok: true, json: async () => (url.includes('gecko') ? gecko : dex) }) });
  assert.equal(await price(), 0.02);
  assert.equal(await price(), 0.02);
  assert.equal(asked, 1); // remembered for five minutes

  at += 6 * 60_000;
  gecko = { data: { attributes: { address: a.toLowerCase(), price_usd: null } } };
  dex = [
    { baseToken: { address: a }, priceUsd: '9', liquidity: { usd: 10 } },
    { baseToken: { address: a }, priceUsd: '0.03', liquidity: { usd: 5000 } },
    { baseToken: { address: address(1) }, priceUsd: '7', liquidity: { usd: 1e9 } },
  ];
  assert.equal(await price(), 0.03);

  dex = [];
  at += 3_600_000;
  assert.equal(await price(), 0.03); // neither answers, so the last price stands in
  at += 6 * 3_600_000;
  await assert.rejects(price(), { noPrice: true }); // too old to trust
});

test('pages show only the wording for the right side of launch day', () => {
  const page = 'a\n<!-- before launch -->\nsoon\n<!-- end -->\n<!-- after launch -->\nhold {{minimum}}<!-- after launch -->!<!-- end -->\n<!-- end -->\nb<!-- before launch -->?<!-- end -->\n\nc {{other}}';
  assert.equal(stage(page), 'a\nsoon\nb?\n\nc {{other}}');
  assert.equal(stage(page, { minimum: '10' }), 'a\nhold 10!\nb\n\nc {{other}}');
});

test('votes that are written wrongly are skipped and explained', () => {
  const good = { id: 'one', question: 'Q?', options: ['a', 'b'], opens: '2027-01-01T00:00Z', closes: '2027-01-02T00:00Z' };
  const { votes, problems } = parseVotes(JSON.stringify([good, good, { ...good, id: 'two', options: ['a'] }, { ...good, id: 'three', closes: 'soon' }]));
  assert.deepEqual(votes.map((v) => v.id), ['one']);
  assert.equal(problems.length, 3);
});

test('the first vote opens when perks do, and its dates are then fixed', async () => {
  const { readFile } = await import('node:fs/promises');
  const text = await readFile(new URL('../content/votes.json', import.meta.url), 'utf8');
  assert.deepEqual(parseVotes(text).problems, []);
  assert.equal(parseVotes(text.replace('"days": 14', '"days": 0')).problems.length, 1);
  const t = voting('tokens');
  t.file = JSON.parse(text);
  const start = t.now;
  const [first] = await t.votes.list();
  assert.equal(first.state, 'open');
  t.now += 5 * 86_400_000;
  assert.equal((await t.votes.list())[0].closes, first.closes);
  assert.equal(Date.parse(first.closes) - start, 14 * 86_400_000);
  t.now = start + 15 * 86_400_000;
  await t.votes.tick();
  const list = await t.votes.list();
  assert.deepEqual([list.length, list[0].state], [1, 'closed']); // it doesn't open again
});

function voting(counting) {
  const db = openDb(':memory:');
  const t = {
    db,
    now: Date.parse('2027-01-01T12:00Z'),
    down: false,
    balances: {},
    file: [{ id: 'next', question: 'What next?', options: ['A', 'B'], opens: '2027-01-01T00:00Z', closes: '2027-01-02T00:00Z' }],
  };
  const token = {
    block: async () => '0x10',
    least: async () => 100n,
    format: (n) => String(n),
    balance: async (a) => {
      if (t.down) throw new Error('down');
      return t.balances[a] ?? 0n;
    },
  };
  t.votes = createVotes({ db, token, counting, now: () => t.now, log: quiet, read: async () => JSON.stringify(t.file) });
  return t;
}

test('votes: one per wallet, can be changed, and tokens moved between wallets count once', async () => {
  const t = voting('wallet');
  t.balances = { [address(1)]: 100n, [address(2)]: 5000n };
  assert.equal(await t.votes.cast('next', 0, address(1)), null);
  assert.equal(await t.votes.cast('next', 0, address(2)), null);
  assert.equal(await t.votes.cast('next', 1, address(2)), null); // changed their mind
  t.balances = { [address(3)]: 100n, [address(2)]: 5000n }; // wallet 1 passes its tokens to wallet 3, which votes too
  assert.equal(await t.votes.cast('next', 0, address(3)), null);
  assert.match(await t.votes.cast('next', 7, address(3)), /Choose one/);
  assert.match(await t.votes.cast('nope', 0, address(3)), /isn’t open/);
  assert.equal((await t.votes.list(address(2)))[0].mine, 1);
  assert.equal((await t.votes.list())[0].result, null); // nothing leaks before the end

  t.now = Date.parse('2027-01-02T00:00Z');
  assert.match(await t.votes.cast('next', 0, address(3)), /isn’t open/);
  t.down = true;
  await t.votes.tick();
  assert.equal((await t.votes.list())[0].state, 'counting'); // never counted from half the balances
  t.down = false;
  await t.votes.tick();
  const { result, ballots } = (await t.votes.list())[0];
  assert.equal(ballots, 3);
  assert.equal(result.dropped, 1);
  assert.deepEqual(result.options.map((o) => [o.votes, o.percent]), [[1, 50], [1, 50]]);
});

test('votes can count by tokens held, and can’t be edited once open', async () => {
  const t = voting('tokens');
  t.balances = { [address(1)]: 100n, [address(2)]: 300n };
  await t.votes.cast('next', 0, address(1));
  await t.votes.cast('next', 1, address(2));
  t.file[0].options = ['B', 'A'];
  t.file.push({ ...t.file[0], id: 'later', opens: '2027-02-01T00:00Z', closes: '2027-02-02T00:00Z' });
  const list = await t.votes.list();
  assert.deepEqual(list[0].options, ['A', 'B']);
  assert.equal(list[1].state, 'ahead');
  t.now = Date.parse('2027-01-03T00:00Z');
  await t.votes.tick();
  assert.deepEqual((await t.votes.list())[0].result.options.map((o) => o.percent), [25, 75]);
});

test('the live site always has the official token, and other computers only when it is set', async () => {
  const { OFFICIAL_TOKEN, tokenAddress } = await import('../src/config.js');
  const other = `0x${'a'.repeat(40)}`;
  assert.match(OFFICIAL_TOKEN, /^0x[0-9a-f]{40}$/);
  for (const unusable of ['', '0x123', 'VEILCK']) assert.equal(tokenAddress(unusable, true), OFFICIAL_TOKEN);
  assert.equal(tokenAddress(other, true), other);
  assert.equal(tokenAddress('', false), '');
});
