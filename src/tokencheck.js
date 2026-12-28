// Token Quantum Check: who can control a token, and has the key behind that control been seen?
// It reads the token's own public functions and upgrade records, follows them to a wallet where it can,
// and says so when it can't.
import { keccak_256 } from '@noble/hashes/sha3.js';
import { CHAINS, keySeen, readChain } from './checker.js';

const MAX_DEPTH = 3; // contracts followed, one behind another
const MAX_SIGNERS = 20;
const MAX_MEMBERS = 10; // wallets listed for each role

const hash = (text) => Buffer.from(keccak_256(Buffer.from(text))).toString('hex');
const selector = (signature) => '0x' + hash(signature).slice(0, 8);
const slot = (name, minus = 1n) => '0x' + (BigInt('0x' + hash(name)) - minus).toString(16).padStart(64, '0');
const word = (n) => BigInt(n).toString(16).padStart(64, '0');

// Functions that name whoever holds a power. Most tokens have one or none of these.
const GETTERS = [
  ['owner()', 'Owner'],
  ['getOwner()', 'Owner'],
  ['admin()', 'Admin'],
  ['defaultAdmin()', 'Admin'],
  ['governance()', 'Admin'],
  ['governor()', 'Admin'],
  ['controller()', 'Admin'],
  ['minter()', 'Can create tokens'],
  ['masterMinter()', 'Can create tokens'],
  ['pauser()', 'Can pause transfers'],
  ['blacklister()', 'Can block wallets'],
  ['feeToSetter()', 'Can set fees'], // exchanges made from Uniswap v2
].map(([signature, power]) => [selector(signature), power]);

// Standard places where upgradeable contracts record who can replace their code.
const UPGRADE = 'Can change the code';
const ADMIN_SLOTS = [slot('eip1967.proxy.admin'), slot('org.zeppelinos.proxy.admin', 0n)];
const CODE_SLOTS = [slot('eip1967.proxy.implementation'), slot('org.zeppelinos.proxy.implementation', 0n)];
const BEACON_SLOT = slot('eip1967.proxy.beacon');

const ROLES = [
  ['0x' + '0'.repeat(64), 'Admin'],
  ['0x' + hash('MINTER_ROLE'), 'Can create tokens'],
  ['0x' + hash('PAUSER_ROLE'), 'Can pause transfers'],
  ['0x' + hash('UPGRADER_ROLE'), UPGRADE],
];
const USES_ROLES = selector('supportsInterface(bytes4)') + '7965db0b'.padEnd(64, '0'); // OpenZeppelin AccessControl
const ROLE_COUNT = selector('getRoleMemberCount(bytes32)');
const ROLE_MEMBER = selector('getRoleMember(bytes32,uint256)');

const [DECIMALS, SUPPLY, NAME, SYMBOL] = ['decimals()', 'totalSupply()', 'name()', 'symbol()'].map(selector);
const [SAFE_OWNERS, SAFE_NEEDED, OLD_NEEDED] = ['getOwners()', 'getThreshold()', 'required()'].map(selector);

// Addresses nobody has a key for. Handing control to one of these gives it up.
const nobody = (address) => BigInt(address) <= 0xffffn || /^0x0*dead$/.test(address) || address === '0xdead000000000000000042069420694206942069';

/* ---- Reading a contract. Null means "it has no such function". An error means the network didn't answer. ---- */
export async function ask(rpcs, method, params, fetchFn = fetch) {
  let last;
  for (const url of rpcs) {
    try {
      const res = await fetchFn(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(6000),
      });
      const body = await res.json();
      if (typeof body.result === 'string' && body.result.startsWith('0x')) return body.result;
      const { code, message = '' } = body.error ?? {};
      if (code === 3 || /revert|invalid opcode|invalid jump|out of gas|stack underflow|bad instruction/i.test(message)) return null;
      throw new Error(message || `HTTP ${res.status}`);
    } catch (err) {
      last = err;
    }
  }
  throw last ?? new Error('no connection configured');
}

export function readAddress(hex) {
  return hex && /^0x0{24}[0-9a-f]{40}$/i.test(hex) ? '0x' + hex.slice(26).toLowerCase() : null;
}
export function readText(hex) {
  if (!hex || hex.length < 66) return '';
  let bytes = Buffer.from(hex.slice(2), 'hex');
  if (bytes.length >= 96 && BigInt('0x' + hex.slice(2, 66)) === 32n) bytes = bytes.subarray(64, 64 + Math.min(Number(BigInt('0x' + hex.slice(66, 130))), 200));
  // Names are written by whoever made the token, so drop anything that isn't plain, visible text.
  return bytes.toString('utf8').replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}
function readList(hex) {
  if (!hex || hex.length < 130 || BigInt('0x' + hex.slice(2, 66)) !== 32n) return null;
  const count = Number(BigInt('0x' + hex.slice(66, 130)));
  if (count < 1 || count > 200 || hex.length < 130 + count * 64) return null;
  const list = Array.from({ length: count }, (_, i) => readAddress('0x' + hex.slice(130 + i * 64, 194 + i * 64)));
  return list.every(Boolean) ? list : null;
}
const readNumber = (hex) => (hex && hex.length === 66 ? BigInt(hex) : null);

/* ---- Following control on one network ---- */
function tracer(chain, { askFn, keyOf }) {
  // A few questions at a time, so the public networks aren't flooded.
  let free = 6;
  const waiting = [];
  async function gate(method, params) {
    if (free > 0) free--;
    else await new Promise((go) => waiting.push(go));
    try {
      return await askFn(chain.rpcs, method, params);
    } finally {
      if (waiting.length) waiting.shift()();
      else free++;
    }
  }
  const call = (to, data) => gate('eth_call', [{ to, data }, 'latest']);
  const read = (to, position) => gate('eth_getStorageAt', [to, position, 'latest']);

  // Every wallet or contract that holds a power over `address`.
  async function controls(address) {
    const [named, admins, code, beacon, usesRoles] = await Promise.all([
      Promise.all(GETTERS.map(async ([data, power]) => [power, readAddress(await call(address, data))])),
      Promise.all(ADMIN_SLOTS.map((s) => read(address, s))),
      Promise.all(CODE_SLOTS.map((s) => read(address, s))),
      read(address, BEACON_SLOT),
      call(address, USES_ROLES),
    ]);
    const found = new Map(); // address -> its powers
    const add = (holder, power) => found.set(holder, (found.get(holder) ?? new Set()).add(power));
    for (const [power, holder] of named) if (holder) add(holder, power);
    const changers = [...admins, beacon].map(readAddress).filter((a) => a && !nobody(a));
    for (const holder of changers) add(holder, UPGRADE);

    let hiddenRoles = false;
    if (readNumber(usesRoles) === 1n) {
      const counts = await Promise.all(ROLES.map(async ([role]) => readNumber(await call(address, ROLE_COUNT + role.slice(2)))));
      hiddenRoles = counts[0] === null || counts.some((n) => n > BigInt(MAX_MEMBERS)); // the contract keeps no list, or it's too long
      await Promise.all(
        ROLES.flatMap(([role, power], r) =>
          Array.from({ length: Math.min(Number(counts[r] ?? 0n), MAX_MEMBERS) }, async (_, i) => {
            const holder = readAddress(await call(address, ROLE_MEMBER + role.slice(2) + word(i)));
            if (holder) add(holder, power);
          }),
        ),
      );
    }
    const upgradeable = [...code, beacon].some((s) => s && BigInt(s) !== 0n);
    return { found, upgradeable, hiddenRoles, hiddenUpgrade: upgradeable && !changers.length };
  }

  // Follows one holder to the wallet, shared wallet or contract at the end.
  // `sure` turns false once control passes through a contract whose rules we can't read.
  // The contract that manages upgrades is the exception: it simply obeys its owner.
  async function follow(address, depth, through, sure, powers) {
    if (nobody(address)) return [{ kind: 'nobody', address, status: 'none', through, sure }];
    const code = await gate('eth_getCode', [address, 'latest']);
    if (code === null) throw new Error('no code answer');
    if (code === '0x' || code.toLowerCase().startsWith('0xef0100')) return [{ kind: 'wallet', address, ...(await keyOf(address)), through, sure }];

    const owners = readList(await call(address, SAFE_OWNERS));
    const needed = owners && (readNumber(await call(address, SAFE_NEEDED)) ?? readNumber(await call(address, OLD_NEEDED)));
    if (owners && needed && needed <= BigInt(owners.length)) return [await shared(address, owners, Number(needed), through, sure)];

    const unread = { kind: 'contract', address, status: 'contract', through, sure };
    if (depth >= MAX_DEPTH) return [unread];
    const { found, hiddenRoles } = await controls(address);
    const next = [...found.keys()].filter((a) => a !== address && !through.includes(a)); // contracts can point back at each other
    if (!next.length) return [unread];
    const ends = (await Promise.all(next.map((a) => follow(a, depth + 1, [...through, address], sure && powers.has(UPGRADE) && found.get(a).has('Owner'), powers)))).flat();
    return hiddenRoles ? [...ends, unread] : ends;
  }

  // A shared wallet (multisig) is exposed once enough of its signers' keys have been seen to approve something.
  async function shared(address, owners, needed, through, sure) {
    const signers = await Promise.all(owners.slice(0, MAX_SIGNERS).map(async (a) => ({ address: a, ...(await keyOf(a)) })));
    const seen = signers.filter((s) => s.status === 'seen').length;
    const unclear = owners.length - signers.filter((s) => s.status === 'seen' || s.status === 'unseen').length;
    const status = seen >= needed ? 'seen' : seen + unclear < needed ? 'unseen' : signers.some((s) => s.status === 'unknown') ? 'unknown' : 'contract';
    return { kind: 'shared', address, status, needed, total: owners.length, seen, signers, through, sure };
  }

  return { gate, call, controls, follow };
}

const WORST = ['seen', 'maybe', 'unfinished', 'contract', 'unclear', 'unseen', 'none']; // shown in this order

// The answer for one network, from everything that was found.
export function judge({ holders, hiddenRoles, hiddenUpgrade, partial }) {
  const real = holders.filter((h) => h.kind !== 'nobody');
  const has = (status, sure) => real.some((h) => h.status === status && (sure === undefined || h.sure === sure));
  if (has('seen', true)) return 'seen';
  if (has('seen')) return 'maybe'; // a seen key sits behind a contract whose rules we can't read
  if (partial || has('unknown')) return 'unfinished';
  if (has('contract')) return 'contract';
  if (hiddenRoles) return 'unclear';
  if (has('unseen')) return hiddenUpgrade && !real.some((h) => h.powers.includes('Owner')) ? 'unclear' : 'unseen';
  if (holders.length && !hiddenUpgrade) return 'none'; // given up, with nothing else found
  return 'unclear';
}

// `any` also reads a contract that isn’t a token, such as an app’s main contract.
async function readNetwork(chain, address, { any = false, ...tools }) {
  const t = tracer(chain, tools);
  const base = { id: chain.id, name: chain.name };
  let token;
  try {
    const code = await t.gate('eth_getCode', [address, 'latest']);
    if (code === null) throw new Error('no code answer');
    if (code === '0x' || code.toLowerCase().startsWith('0xef0100')) return { ...base, ok: true, found: 'nothing' };
    const [decimals, supply, name, symbol] = (await Promise.all([DECIMALS, SUPPLY, NAME, SYMBOL].map((s) => t.call(address, s))));
    if (!any && (readNumber(decimals) === null || readNumber(decimals) > 77n || readNumber(supply) === null)) return { ...base, ok: true, found: 'contract' };
    token = { name: readText(name), symbol: readText(symbol) };
  } catch {
    return { ...base, ok: false };
  }

  const result = { ...base, ok: true, found: 'token', token, upgradeable: false, hiddenRoles: false, hiddenUpgrade: false, partial: false, holders: [] };
  try {
    const { found, ...facts } = await t.controls(address);
    Object.assign(result, facts);
    const ends = new Map();
    await Promise.all(
      [...found].map(async ([holder, powers]) => {
        let list = [];
        try {
          list = holder === address.toLowerCase() ? [{ kind: 'contract', address: holder, status: 'contract', through: [], sure: true }] : await t.follow(holder, 1, [], true, powers);
        } catch {
          result.partial = true;
        }
        for (const end of list) {
          const same = ends.get(end.address);
          if (!same) ends.set(end.address, { ...end, powers: new Set(powers) });
          else {
            for (const p of powers) same.powers.add(p);
            if (end.sure && !same.sure) Object.assign(same, { sure: true, through: end.through });
          }
        }
      }),
    );
    const order = ['seen', 'unknown', 'contract', 'unseen', 'none'];
    result.holders = [...ends.values()]
      .map((h) => ({ ...h, powers: [...h.powers] }))
      .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  } catch {
    result.partial = true;
  }
  return { ...result, status: judge(result) };
}

// Has this wallet's key been seen on any network? The wallet check's own test, without reading balances.
export async function readKey(address, { read = readChain, chains = CHAINS } = {}) {
  const answers = await Promise.all(chains.map((c) => read(c, address, { tokens: false, sentOnly: true })));
  const seenOn = answers.filter(keySeen).map((c) => c.name);
  if (seenOn.length) return { status: 'seen', seenOn };
  if (answers.some((c) => !c.ok)) return { status: 'unknown', seenOn };
  // Code at the same address on another network: not an ordinary wallet, so "unseen" would be a guess.
  return { status: answers.some((c) => c.kind === 'contract') ? 'contract' : 'unseen', seenOn };
}

export async function checkToken(address, { keyCheck = readKey, askFn = ask, chains = CHAINS, any = false, onNetwork = () => {} } = {}) {
  const keys = new Map();
  const turns = Array.from({ length: 4 }, () => Promise.resolve()); // four wallets at a time
  let turn = 0;
  const keyOf = (wallet) => {
    if (!keys.has(wallet)) {
      const i = turn++ % turns.length;
      turns[i] = turns[i].then(() => keyCheck(wallet)).catch(() => ({ status: 'unknown', seenOn: [] }));
      keys.set(wallet, turns[i]);
    }
    return keys.get(wallet);
  };
  const networks = await Promise.all(
    chains.map(async (c) => {
      const network = await readNetwork(c, address, { any, askFn, keyOf });
      onNetwork({ id: c.id, ok: network.ok });
      return network;
    }),
  );
  const tokens = networks.filter((n) => n.found === 'token');
  const silent = networks.filter((n) => !n.ok).map((n) => n.name);
  const found = tokens.length ? 'token' : silent.length ? 'unfinished' : networks.some((n) => n.found === 'contract') ? 'contract' : 'nothing';
  return { address, checkedAt: new Date().toISOString(), found, silent, tokens: tokens.map(({ ok, found: _, ...n }) => n).sort((a, b) => WORST.indexOf(a.status) - WORST.indexOf(b.status)) };
}
