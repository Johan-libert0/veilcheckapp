// Who is allowed to spend a wallet's tokens on Robinhood Chain right now.
// The wallet's history says where to look. What counts is each contract's answer today, so anything already cancelled or used up is left out.
import { ask, addressIn, CHAIN, RECORDS, TOPICS } from './activity.js';
import { askAll, amountText, word, wordAt, words } from './calls.js';

export const PERMIT2 = '0x000000000022d473030f116ddee9f6b43ac78ba3';
const MOST = 400; // approvals looked at for one wallet, newest first
const UNLIMITED = 1n << 128n; // no real balance is this large
const ENDLESS = new Set([(1n << 96n) - 1n, (1n << 160n) - 1n]); // what some tokens and Permit2 use for "no limit"

// The approvals a wallet has ever given, once each, newest first.
export function given(logs) {
  const seen = new Map();
  for (const { address, topics, block, tx } of logs) {
    let item;
    if (topics[0] === TOPICS.approval && topics.length === 3) item = { kind: 'token', token: address, spender: addressIn(topics[2]) };
    else if (topics[0] === TOPICS.approval && topics.length === 4) item = { kind: 'nft', token: address, spender: addressIn(topics[2]), id: BigInt(topics[3]).toString() };
    else if (topics[0] === TOPICS.forAll && topics.length === 3) item = { kind: 'collection', token: address, spender: addressIn(topics[2]) };
    else if ([TOPICS.permit2Approval, TOPICS.permit2Permit].includes(topics[0]) && address === PERMIT2 && topics.length === 4) item = { kind: 'permit2', token: addressIn(topics[2]), spender: addressIn(topics[3]) };
    if (!item) continue;
    // For a single NFT, only the last approval can still stand
    const key = item.kind === 'nft' ? `nft ${item.token} ${item.id}` : `${item.kind} ${item.token} ${item.spender}`;
    seen.delete(key);
    seen.set(key, { ...item, block, tx });
  }
  return [...seen.values()].reverse().filter((a) => !/^0x0{40}$/.test(a.spender));
}

const question = (owner, a) =>
  a.kind === 'token' ? [{ to: a.token, data: `0xdd62ed3e${word(owner)}${word(a.spender)}` }]
  : a.kind === 'collection' ? [{ to: a.token, data: `0xe985e9c5${word(owner)}${word(a.spender)}` }]
  : a.kind === 'permit2' ? [{ to: PERMIT2, data: `0x927da105${word(owner)}${word(a.token)}${word(a.spender)}` }]
  : [{ to: a.token, data: `0x081812fc${word(a.id)}` }, { to: a.token, data: `0x6352211e${word(a.id)}` }];

export function createApprovals({ activity, names = () => new Map(), all = askAll, call = ask, now = Date.now }) {
  async function read(owner, onStep = () => {}) {
    const me = owner.toLowerCase();
    const code = await call(CHAIN.rpcs, 'eth_getCode', [me, 'latest']);
    if (code !== '0x' && !code.toLowerCase().startsWith('0xef0100')) return { address: owner, contract: true, approvals: [] };
    const { sent, logs, since } = await activity.scan(me, onStep);
    const ever = given(logs);
    const list = ever.slice(0, MOST);
    onStep({ step: 'asking' });

    // Which ones still stand
    const questions = list.map((a) => question(me, a));
    const answers = await all(questions.flat());
    let at = 0;
    const live = [];
    let unread = 0;
    for (const [i, a] of list.entries()) {
      const got = answers.slice(at, (at += questions[i].length));
      if (got[0] === null) {
        unread += a.kind !== 'nft'; // an NFT that no longer exists can't be asked about
        continue;
      }
      if (a.kind === 'token') {
        const amount = wordAt(got[0], 0);
        if (amount > 0n) live.push({ ...a, amount });
      } else if (a.kind === 'collection') {
        if (wordAt(got[0], 0) === 1n) live.push(a);
      } else if (a.kind === 'permit2') {
        const amount = wordAt(got[0], 0);
        const ends = Number(wordAt(got[0], 1));
        if (amount > 0n && ends * 1000 > now()) live.push({ ...a, amount, ends });
      } else if (got[1] && addressIn(got[1]) === me && addressIn(got[0]) === a.spender) live.push(a);
    }

    // What to call each one, and what it could reach
    const tokens = [...new Set(live.map((a) => a.token))];
    const facts = await all(tokens.flatMap((to) => [{ to, data: '0x95d89b41' }, { to, data: '0x06fdde03' }, { to, data: '0x313ce567' }, { to, data: `0x70a08231${word(me)}` }]));
    const about = new Map(tokens.map((t, i) => {
      const [symbol, name, decimals, held] = facts.slice(i * 4, i * 4 + 4);
      const places = decimals ? Number(wordAt(decimals, 0)) : 0;
      return [t, { symbol: words(symbol) || 'Unnamed', name: words(name, 40), decimals: places <= 36 ? places : 0, held: held ? wordAt(held, 0) : 0n }];
    }));
    const known = names();
    const spenders = [...new Set(live.map((a) => a.spender))];
    const codes = new Map(await Promise.all(spenders.map(async (s) => [s, s === PERMIT2 ? '0x01' : await call(CHAIN.rpcs, 'eth_getCode', [s, 'latest']).catch(() => null)])));
    // When it was given, and whether this wallet sent it. A fake token can invent an approval in anyone's name.
    const sources = new Map(await Promise.all([...new Set(live.map((a) => a.tx))].slice(0, 60).map(async (tx) => {
      const t = await call(RECORDS, 'eth_getTransactionByHash', [tx], { tries: 3 }).catch(() => null);
      const block = t && (await call(RECORDS, 'eth_getBlockByNumber', [t.blockNumber, false], { tries: 3 }).catch(() => null));
      return [tx, t && { own: t.from.toLowerCase() === me, at: block ? new Date(Number(block.timestamp) * 1000).toISOString() : null }];
    })));

    const approvals = live.map((a) => {
      const t = about.get(a.token);
      const spenderCode = codes.get(a.spender);
      const person = spenderCode === '0x' || Boolean(spenderCode?.toLowerCase().startsWith('0xef0100'));
      const endless = a.amount !== undefined && (a.amount >= UNLIMITED || ENDLESS.has(a.amount));
      const held = ['token', 'permit2'].includes(a.kind) ? amountText(t.held, t.decimals) : t.held.toLocaleString('en-US');
      return {
        kind: a.kind,
        token: a.token,
        symbol: t.symbol,
        name: t.name,
        ...(a.id !== undefined && { id: a.id }),
        spender: a.spender,
        spenderName: a.spender === PERMIT2 ? 'Permit2' : (known.get(a.spender) ?? null),
        person,
        amount: a.amount === undefined ? null : endless ? 'unlimited' : amountText(a.amount, t.decimals),
        held,
        holds: t.held > 0n,
        ...(a.ends && { ends: new Date(a.ends * 1000).toISOString() }),
        given: sources.get(a.tx)?.at ?? null,
        own: sources.get(a.tx)?.own ?? null,
        tx: a.tx,
      };
    });
    // The ones worth a look first: a person rather than an app, then anything that can reach tokens held now
    const weight = (a) => (a.person ? 4 : 0) + (a.holds ? 2 : 0) + (a.amount === 'unlimited' || a.kind === 'collection' ? 1 : 0);
    approvals.sort((a, b) => weight(b) - weight(a));
    let from = null;
    if (since !== null) {
      const block = await call(RECORDS, 'eth_getBlockByNumber', [`0x${since.toString(16)}`, false], { tries: 3 }).catch(() => null);
      from = block ? new Date(Number(block.timestamp) * 1000).toISOString() : 'unknown';
    }
    return { address: owner, contract: false, checkedAt: new Date(now()).toISOString(), sent, approvals, from, unread: unread + Math.max(0, ever.length - MOST), delegated: code !== '0x' };
  }
  return { read };
}
