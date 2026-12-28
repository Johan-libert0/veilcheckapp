// Score history, change detection, token discovery, names, posts, the Telegram bot and shared pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countCard, resultCard, tokenCard } from '../src/cards.js';
import { atom, compareControl, describe, plainName, publicChange, snapshot } from '../src/changes.js';
import { openDb } from '../src/db.js';
import { createDiscovery } from '../src/discover.js';
import { createExposure } from '../src/exposure.js';
import { contractSteps, proofSteps } from '../src/launch-check.js';
import { nameHash, readName, resolveName } from '../src/names.js';
import { createPoster, oauthHeader } from '../src/post.js';
import { createScores } from '../src/project-scores.js';
import { parseProof } from '../src/proof.js';
import { createTelegram } from '../src/telegram.js';

const address = (n) => '0x' + String(n).padStart(40, '0');
const quiet = { log() {}, error() {} };
const holder = (n, status, powers = ['Owner'], o = {}) => ({ address: address(n), kind: 'wallet', status, sure: true, powers, ...o });
const network = (status, holders, o = {}) => ({ id: 'robinhood', status, holders, partial: false, upgradeable: false, ...o });
const kept = (n, score) => ({ status: n.status, score, control: snapshot(n) });

test('changes are found between two full answers, and never from a gap', () => {
  const before = kept(network('unseen', [holder(1, 'unseen')]), 10);
  const kinds = (after) => compareControl(before, after).map((c) => c.kind);
  assert.deepEqual(kinds(before), []);
  assert.deepEqual(kinds(kept(network('seen', [holder(1, 'seen')]), 70)), ['key']);
  assert.deepEqual(kinds(kept(network('unseen', [holder(2, 'unseen')]), 10)), ['control']);
  assert.deepEqual(kinds(kept(network('unseen', [holder(1, 'unseen', ['Owner', 'Admin'])]), 10)), ['control']);
  assert.deepEqual(kinds(kept(network('none', [holder(0, 'none')]), 5)), ['given-up']);
  assert.equal(snapshot(network('seen', [holder(1, 'seen')], { partial: true })), null);
  assert.equal(snapshot(network('seen', [holder(1, 'unknown')])), null);
  assert.deepEqual(compareControl({ status: 'seen', score: 70 }, before), []); // saved before control was kept
});

test('scores keep one entry a day, and a change is saved once', async () => {
  const db = openDb(':memory:');
  let now = Date.parse('2027-01-01T10:00:00Z');
  let result = network('unseen', [holder(9, 'unseen')]);
  const list = { listed: 'x', tokens: [{ address: address(1), symbol: 'A', name: 'A' }], apps: [] };
  let found = [];
  const job = createScores({ db, list, found: () => found, now: () => now, check: async () => ({ checkedAt: new Date(now).toISOString(), tokens: [result] }) });
  const later = async (hours) => ((now += hours * 3_600_000), await job.tick());
  await job.tick();
  await later(7);
  assert.equal(db.scoreDays(address(1)).length, 1);
  assert.equal(job.read().tokens[0].week, null); // one day can't be compared
  result = network('unseen', [holder(9, 'unknown')], { partial: true });
  await later(24);
  result = network('seen', [holder(9, 'seen')]);
  await later(7);
  await later(7);
  assert.deepEqual(db.changes().map((c) => [c.kind, c.from, c.to]), [['key', 10, 70]]);
  const [row] = job.read().tokens;
  assert.deepEqual([row.week, row.days.length, 'control' in row], [60, 3, false]);

  found = [{ address: address(2), symbol: 'NEW', name: 'New', found: '2027-01-02' }];
  await later(7);
  assert.deepEqual([db.changes()[0].kind, job.read().tokens[1].added], ['new', '2027-01-02']);
  assert.equal(db.changesOf(address(1)).length, 1);
});

test('a large wallet whose key is first seen is reported, unless the counts can’t be compared', async () => {
  const db = openDb(':memory:');
  let day = '2027-01-01';
  let status = 'unseen';
  const seen = [];
  const run = (listed) => createExposure({ db, list: { listed, exchanges: { X: [address(1)] } }, now: () => new Date(`${day}T01:00:00Z`), pauseMs: 0, name: 'Test', onKeysSeen: (rows) => seen.push(rows[0].address), check: async (a) => ({ address: a, status, usd: 1, valuePartial: false }) }).tick();
  await run('one');
  [day, status] = ['2027-01-02', 'seen'];
  await run('one');
  assert.deepEqual(seen, [address(1)]);
  [day, status] = ['2027-01-03', 'unseen'];
  await run('one');
  [day, status] = ['2027-01-04', 'seen'];
  await run('two');
  assert.equal(seen.length, 1);
});

test('a token’s own name can’t add links, mentions or code to our words', () => {
  assert.equal(plainName('@someone https://x.co/<b>', address(1)), 'someone httpsxcob');
  assert.equal(plainName('://', address(1)), '0x0000…0001');
  const bad = { id: 1, at: '2027-01-01T00:00:00.000Z', address: address(1), symbol: '</title><script>', kind: 'key', powers: ['Owner'], from: 10, to: 70 };
  assert.ok(!atom([bad], 'https://example.com').includes('<script'));
  assert.ok(describe(bad).text.includes('from 10 to 70'));
  assert.equal(publicChange(bad).page, `/token/${address(1)}`);
  assert.equal(publicChange({ ...bad, kind: 'wallet' }).page, `/app#wallet=${address(1)}`);
});

test('new tokens must pass the whole rule, and copies are left out', async () => {
  const db = openDb(':memory:');
  const tokens = { 1: ['GOOD', 9e5, 2e4, 5000], 2: ['POOR', 1e5, 2e4, 5000], 3: ['QUIET', 9e5, 10, 5000], 4: ['FEW', 9e5, 2e4, 10], 5: ['known', 9e5, 2e4, 5000], 6: ['Good', 8e5, 2e4, 5000] };
  const side = (n) => ({ data: { id: `robinhood_${address(n)}` } });
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(url);
    const data = url.includes('/pools') ? (url.includes('page=1') ? [1, 2, 3, 4, 5, 6, 7].map((n) => ({ relationships: { base_token: side(n), quote_token: side(7) } })) : [])
      : url.includes('/multi/') ? Object.entries(tokens).map(([n, [symbol, reserve, volume]]) => ({ attributes: { address: address(n), symbol, name: symbol, total_reserve_in_usd: String(reserve), volume_usd: { h24: String(volume) } } }))
      : { attributes: { holders: { count: Object.entries(tokens).find(([n]) => url.includes(address(n)))[1][3] } } };
    return { ok: true, json: async () => ({ data }) };
  };
  let added = 0;
  const job = createDiscovery({ db, listed: [{ address: address(7), symbol: 'KNOWN' }], fetchFn, pauseMs: 0, onAdded: () => added++ });
  await job.tick();
  assert.deepEqual([job.read().map((t) => t.symbol), added], [['GOOD'], 1]);
  const before = asked.length;
  await job.tick(); // once a day
  assert.equal(asked.length, before);
  assert.ok(!asked.find((u) => u.includes('/multi/')).includes(address(7)));
});

test('only plain .eth names are read, and a name that leads nowhere says so', async () => {
  assert.equal(readName(' Vitalik.eth '), 'vitalik.eth');
  assert.equal(readName('pay.vitalik.eth'), 'pay.vitalik.eth');
  for (const bad of ['vitаlik.eth', 'xn--vitlik-6fg.eth', '.eth', 'a..eth', 'vitalik.com', 'a b.eth', null]) assert.equal(readName(bad), null, String(bad));
  assert.equal(nameHash('eth'), '93cdeb708b7545dc668eb9280176169d1c33cfd8ed6f04690a0bcc88a93fc4ae'); // from the ENS documentation
  const word = (n) => '0x' + address(n).slice(2).padStart(64, '0');
  assert.equal(await resolveName('a.eth', { rpcs: [], askFn: async (_, __, [{ data }]) => word(data.startsWith('0x0178b8bf') ? 5 : 6) }), address(6));
  assert.equal(await resolveName('a.eth', { rpcs: [], askFn: async () => word(0) }), null);
  await assert.rejects(resolveName('a.eth', { rpcs: [], askFn: async () => { throw new Error('down'); } }));
});

test('posts go out once, are tried again after an error, and old news stays unposted', async () => {
  const db = openDb(':memory:');
  const now = Date.now();
  const change = (hoursAgo) => ({ at: new Date(now - hoursAgo * 3_600_000).toISOString(), address: address(1), kind: 'score', symbol: 'A', from: 5, to: 60 });
  db.addChange(change(30));
  db.addChange(change(1));
  let fail = true;
  const sent = [];
  const poster = createPoster({ db, site: 'https://example.com', log: quiet, targets: [{ name: 'X', send: async (text) => { if (fail) throw new Error('down'); sent.push(text); } }] });
  await poster.tick();
  fail = false;
  await poster.tick();
  await poster.tick();
  assert.equal(sent.length, 1);
  assert.ok(sent[0].endsWith(`https://example.com/token/${address(1)}`) && sent[0].length < 280);
});

test('requests to X are signed the way X expects', () => {
  const header = oauthHeader({ url: 'https://api.x.com/2/tweets', method: 'POST', keys: { apiKey: 'k', apiSecret: 's', token: 't', tokenSecret: 'u' }, nonce: 'n', time: 1 });
  assert.ok(header.startsWith('OAuth oauth_consumer_key="k", '));
  assert.ok(header.endsWith('oauth_signature="piCXmvDmecHxsynVzS3ojvkOwe8%3D"')); // worked out separately, in Python
});

test('the bot answers only its own commands, and only admins change a group’s list', async () => {
  let status = 'member';
  let code = 403;
  const fetchFn = async (url) => (url.endsWith('getChatMember') ? { json: async () => ({ ok: true, result: { status } }) } : { status: code, json: async () => ({ ok: code === 200, error_code: code }) });
  const actions = { check: async (t) => `checked ${t}`, watch: async (t) => `watching ${t}`, list: () => 'list', stop: () => 'stopped' };
  const bot = createTelegram({ token: 'x', actions, site: 'https://example.com', fetchFn, log: quiet });
  const say = (text, type = 'private') => bot.answer({ text, chat: { id: 1, type }, from: { id: 2 } });
  assert.equal(await say('/check 0x1 more'), 'checked 0x1');
  assert.equal(await say('hello', 'group'), null);
  assert.equal(await say('/check@OtherBot 0x1', 'group'), null);
  assert.match(await say('/watch 0x1', 'group'), /Only an admin/);
  assert.match(await say('/stop', 'group'), /Only an admin/);
  status = 'administrator';
  assert.equal(await say('/watch 0x1', 'group'), 'watching 0x1');
  const items = [{ kind: 'wallet', address: address(1), was: 'unseen', state: 'seen' }];
  assert.equal(await bot.alert(1, items), 'gone');
  code = 500;
  await assert.rejects(bot.alert(1, items));
  code = 200;
  assert.equal(await bot.alert(1, items), 'sent');
});

test('shared pictures are real PNG files of the right size, whatever a token is called', async () => {
  const usd = (n) => ({ usd: n, wallets: 1 });
  const cards = await Promise.all([
    tokenCard({ address: address(1), symbol: '<&"猫', name: 'x', status: 'seen', score: 85, checkedAt: '2027-01-01' }, 'example.com'),
    tokenCard({ address: address(1), status: 'waiting' }, 'example.com'),
    resultCard({ status: 'seen', score: 100, at: '2027-01-01' }, 'example.com'),
    countCard({ name: 'Index', wallets: 3, totals: { seen: usd(5), unseen: usd(0), contract: usd(0) }, at: '2027-01-01' }, 'example.com'),
  ]);
  for (const png of cards) assert.deepEqual([png.subarray(1, 4).toString(), png.readUInt32BE(16), png.readUInt32BE(20)], ['PNG', 1200, 630]);
});

test('the launch check asks for every detail, and names what still has control', () => {
  const steps = proofSteps(parseProof(JSON.stringify({ supply: '1', wallets: [{ name: 'Team' }] })));
  assert.deepEqual(steps.filter((s) => s.done).map((s) => s.name), ['Total supply']);
  assert.equal(contractSteps({ tokens: [network('none', [holder(0, 'none', ['Owner'], { kind: 'nobody' })])], silent: [] }).every((s) => s.done), true);
  assert.match(contractSteps({ tokens: [network('seen', [holder(1, 'seen', ['Can create tokens'])])], silent: [] })[0].fix, /Can create tokens/);
  assert.match(contractSteps({ tokens: [network('unclear', [])], silent: [] })[0].fix, /owner\(\)/);
});
