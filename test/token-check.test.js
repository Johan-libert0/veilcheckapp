import test from 'node:test';
import assert from 'node:assert/strict';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { createSigner } from '../src/signer.js';
import { ask, checkToken, readText } from '../src/tokencheck.js';
import { verifyReport } from '../src/verify.js';

// A pretend network. Each contract lists what its functions and storage answer.
const hash = (text) => Buffer.from(keccak_256(Buffer.from(text))).toString('hex');
const at = (n) => '0x' + String(n).padStart(2, '0').repeat(20);
const word = (v) => BigInt(v).toString(16).padStart(64, '0');
const text = (s) => '0x' + word(32) + word(Buffer.byteLength(s)) + Buffer.from(s).toString('hex').padEnd(64, '0');
const list = (...a) => '0x' + word(32) + word(a.length) + a.map(word).join('');
const slot = (name) => '0x' + word(BigInt('0x' + hash(name)) - 1n);
const ADMIN = slot('eip1967.proxy.admin');
const CODE = slot('eip1967.proxy.implementation');
const DEAD = '0x000000000000000000000000000000000000dead';
const TOKEN = at(99);
const MINTER = hash('MINTER_ROLE');

const fn = (signature, args = '') => '0x' + hash(signature).slice(0, 8) + args;
const contract = (functions = {}, slots = {}) => ({ calls: Object.fromEntries(Object.entries(functions).map(([k, v]) => [k.startsWith('0x') ? k : fn(k), v.length > 42 ? v : '0x' + word(v)])), slots });
const coin = (functions, slots) => contract({ 'decimals()': '0x12', 'totalSupply()': '0x64', 'name()': text('Test Coin'), 'symbol()': text('TEST'), ...functions }, slots);

const one = [{ id: 'one', name: 'One', rpcs: ['one'] }];
function run(contracts, { seen = [], unknown = [], silent = () => false, chains = one } = {}) {
  const askFn = async ([network], method, [address, data]) => {
    const to = method === 'eth_call' ? address.to : address;
    const asked = method === 'eth_call' ? address.data : data;
    if (silent(network, method, to, asked)) throw new Error('no answer');
    const c = contracts[to];
    if (method === 'eth_getCode') return c ? '0x60' : '0x';
    if (method === 'eth_getStorageAt') return '0x' + word(c?.slots[asked] ?? 0);
    return c?.calls[asked] ?? null;
  };
  const keyCheck = async (a) => ({ status: seen.includes(a) ? 'seen' : unknown.includes(a) ? 'unknown' : 'unseen', seenOn: seen.includes(a) ? ['One'] : [] });
  return checkToken(TOKEN, { askFn, keyCheck, chains });
}
const status = async (...args) => (await run(...args)).tokens[0].status;

test('one wallet in control: the answer follows its key', async () => {
  const world = { [TOKEN]: coin({ 'owner()': at(11) }) };
  assert.equal(await status(world, { seen: [at(11)] }), 'seen');
  assert.equal(await status(world), 'unseen');
  assert.equal(await status(world, { unknown: [at(11)] }), 'unfinished');
  const r = await run(world, { seen: [at(11)] });
  assert.deepEqual(r.tokens[0].token, { name: 'Test Coin', symbol: 'TEST' });
  assert.deepEqual(r.tokens[0].holders[0].powers, ['Owner']);
});

test('control given up, unless something else is still in control', async () => {
  assert.equal(await status({ [TOKEN]: coin({ 'owner()': '0x0' }) }), 'none');
  assert.equal(await status({ [TOKEN]: coin({ 'owner()': DEAD }) }), 'none');
  assert.equal(await status({ [TOKEN]: coin({ 'owner()': DEAD, 'minter()': at(11) }) }, { seen: [at(11)] }), 'seen');
  assert.equal(await status({ [TOKEN]: coin({ 'owner()': DEAD }, { [CODE]: at(55) }) }), 'unclear'); // its code can still change
  assert.equal(await status({ [TOKEN]: coin() }), 'unclear'); // no record at all
});

test('a shared wallet is exposed once enough signers’ keys are seen', async () => {
  const world = { [TOKEN]: coin({ 'owner()': at(20) }), [at(20)]: contract({ 'getOwners()': list(at(11), at(12), at(13)), 'getThreshold()': '0x2' }) };
  assert.equal(await status(world, { seen: [at(11)] }), 'unseen');
  assert.equal(await status(world, { seen: [at(11), at(12)] }), 'seen');
  assert.equal(await status(world, { seen: [at(11)], unknown: [at(12)] }), 'unfinished');
  const [h] = (await run(world, { seen: [at(11), at(12)] })).tokens[0].holders;
  assert.deepEqual([h.kind, h.needed, h.total, h.seen], ['shared', 2, 3, 2]);
});

test('control through other contracts', async () => {
  // The upgrade manager simply obeys its owner.
  const manager = { [TOKEN]: coin({}, { [CODE]: at(55), [ADMIN]: at(30) }), [at(30)]: contract({ 'owner()': at(11) }) };
  assert.equal(await status(manager, { seen: [at(11)] }), 'seen');
  // Any other contract may limit what its owner can do.
  const other = { [TOKEN]: coin({ 'owner()': at(30) }), [at(30)]: contract({ 'owner()': at(11) }) };
  assert.equal(await status(other, { seen: [at(11)] }), 'maybe');
  // A contract with nobody behind it, and two that point at each other.
  assert.equal(await status({ [TOKEN]: coin({ 'owner()': at(30) }), [at(30)]: contract() }), 'contract');
  assert.equal(await status({ [TOKEN]: coin({ 'owner()': at(30) }), [at(30)]: contract({ 'owner()': at(31) }), [at(31)]: contract({ 'owner()': at(30) }) }), 'contract');
});

test('roles are read when listed, and admitted to when they aren’t', async () => {
  const uses = fn('supportsInterface(bytes4)', '7965db0b'.padEnd(64, '0'));
  const count = (role) => fn('getRoleMemberCount(bytes32)', role);
  const member = (role, i) => fn('getRoleMember(bytes32,uint256)', role + word(i));
  const none = { [count(hash('PAUSER_ROLE'))]: '0x0', [count(hash('UPGRADER_ROLE'))]: '0x0' };
  const admin = '0'.repeat(64);
  const listed = { [TOKEN]: coin({ [uses]: '0x1', ...none, [count(admin)]: '0x1', [member(admin, 0)]: at(11), [count(MINTER)]: '0x1', [member(MINTER, 0)]: at(12) }) };
  const r = await run(listed, { seen: [at(12)] });
  assert.equal(r.tokens[0].status, 'seen');
  assert.deepEqual(r.tokens[0].holders.map((h) => [h.address, h.powers[0]]), [[at(12), 'Can create tokens'], [at(11), 'Admin']]);
  assert.equal(await status({ [TOKEN]: coin({ [uses]: '0x1', 'owner()': at(11) }) }), 'unclear');
});

test('a network that doesn’t answer is never read as a good result', async () => {
  const world = { [TOKEN]: coin({ 'owner()': at(11) }) };
  assert.equal((await run(world, { silent: () => true })).found, 'unfinished');
  assert.equal(await status(world, { silent: (n, method) => method === 'eth_getStorageAt' }), 'unfinished');
  const two = [...one, { id: 'two', name: 'Two', rpcs: ['two'] }];
  const r = await run(world, { chains: two, silent: (n) => n === 'two' });
  assert.deepEqual([r.found, r.silent, r.tokens.length], ['token', ['Two'], 1]);
});

test('wallets and other contracts are told apart from tokens', async () => {
  assert.equal((await run({})).found, 'nothing');
  assert.equal((await run({ [TOKEN]: contract({ 'owner()': at(11) }) })).found, 'contract');
});

test('"no such function" and "no answer" are different', async () => {
  const reply = (body) => async () => ({ status: 200, json: async () => body });
  assert.equal(await ask(['a'], 'eth_call', [], reply({ error: { code: 3, message: 'execution reverted' } })), null);
  await assert.rejects(ask(['a'], 'eth_call', [], reply({ error: { code: -32005, message: 'rate limit' } })));
});

test('token names are cleaned before they are shown', () => {
  assert.equal(readText(text('US‮DC\u0000\n Coin')), 'USDC Coin');
  assert.equal(readText(text('x'.repeat(90))).length, 40);
  assert.equal(readText('0x' + Buffer.from('MKR').toString('hex').padEnd(64, '0')), 'MKR'); // older tokens
  assert.equal(readText(null), '');
});

test('a token report is signed, and a changed one is refused', async () => {
  const signer = createSigner({ seedHex: '11'.repeat(32) });
  const file = await signer.signToken(await run({ [TOKEN]: coin({ 'owner()': at(11) }) }, { seen: [at(11)] }));
  const { report } = verifyReport(file, signer.key);
  assert.deepEqual([report.type, report.address, report.networks[0].result], ['token', TOKEN, 'seen']);
  assert.equal(verifyReport({ ...file, payload: file.payload.replace('"result":"seen"', '"result":"none"') }, signer.key).reason, 'signature');
});
