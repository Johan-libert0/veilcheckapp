// What's worth knowing about an address before sending to it on Robinhood Chain.
import { keccak_256 } from '@noble/hashes/sha3.js';
import { ask, addressIn, CHAIN, RECORDS, TOPICS } from './activity.js';
import { askAll, amountText, word, wordAt, words } from './calls.js';
import { checkWallet, readChain } from './checker.js';

const DEAD = new Set(['0x000000000000000000000000000000000000dead', '0xdeaddeaddeaddeaddeaddeaddeaddeaddeaddead']);
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;

// Addresses can carry a built-in typing check: the mix of capital and small letters (EIP-55).
export function withCheck(address) {
  const plain = address.slice(2).toLowerCase();
  const hash = Buffer.from(keccak_256(new TextEncoder().encode(plain))).toString('hex');
  return `0x${[...plain].map((c, i) => (parseInt(hash[i], 16) > 7 ? c.toUpperCase() : c)).join('')}`;
}
export function mistyped(address) {
  const letters = address.slice(2);
  return letters !== letters.toLowerCase() && letters !== letters.toUpperCase() && withCheck(address) !== `0x${letters}`;
}

// The same start and end as another address, but a different middle. Scammers make these, because most people only compare the ends.
export function lookalike(a, b) {
  const [x, y] = [a.slice(2).toLowerCase(), b.slice(2).toLowerCase()];
  if (x === y) return false;
  let start = 0;
  let end = 0;
  while (x[start] === y[start]) start++;
  while (x[39 - end] === y[39 - end]) end++;
  return start >= 3 && end >= 3 && start + end >= 7;
}

const keyOnly = (address) => checkWallet(address, { read: (c, a) => readChain(c, a, { tokens: false }), prices: async () => null });

export function createSendCheck({ activity, all = askAll, call = ask, look = keyOnly, listed = () => [] }) {
  // The quick part: what the address is, and what sending would do
  async function check({ to, from }) {
    const target = to.toLowerCase();
    const findings = [];
    const add = (tone, title, text) => findings.push({ tone, title, text });
    if (mistyped(to)) {
      add('stop', 'This address has a typing mistake', 'Its capital and small letters don’t match the rest of it, so at least one character is wrong. Copy it again from where you got it.');
      return { to, findings };
    }
    if (/^0x0{38}[0-9a-f]{2}$/.test(target) || DEAD.has(target)) {
      add('stop', 'Nobody can use this address', 'Anything sent here is gone for good.');
      return { to: withCheck(to), findings };
    }
    if (from && from.toLowerCase() === target) {
      add('stop', 'This is your own address', 'You’d be sending to the wallet you’re sending from.');
      return { to: withCheck(to), findings };
    }
    if (from && lookalike(from, to)) add('stop', 'This looks like your own address, but isn’t', 'The start and end match yours and the middle doesn’t. Scammers make addresses like this. Compare every character.');

    const [there, mine, token] = await Promise.all([look(to), from ? look(from) : null, all([{ to, data: '0x313ce567' }, { to, data: '0x18160ddd' }, { to, data: '0x95d89b41' }]).catch(() => [])]);
    const home = there.chains.find((c) => c.id === CHAIN.id);
    if (!home.ok) add('warn', 'We couldn’t read this address', 'Robinhood Chain didn’t answer, so we can’t say what’s there. Give it a moment, then check again.');
    else if (home.kind === 'contract') {
      if (token[0] && token[1]) add('stop', 'This is a token’s own contract', `It belongs to ${words(token[2]) || 'a token'}, not to a person. Tokens sent to a token’s contract are normally lost for good.`);
      else add('warn', 'This is a contract, not a normal wallet', 'It could be an exchange, an app or a shared wallet. Only send if the owner told you it takes direct payments on Robinhood Chain.');
    }
    if (home.ok && home.kind !== 'contract') {
      const read = there.chains.filter((c) => c.ok);
      const used = read.some((c) => c.sent > 0 || c.eth !== '0' || c.kind === 'contract');
      if (used) add('good', 'This address has been used before', home.sent > 0 ? `It has sent ${home.sent.toLocaleString('en-US')} ${home.sent === 1 ? 'transaction' : 'transactions'} on Robinhood Chain.` : 'We found activity or a balance on at least one of the networks we read.');
      else if (read.length === there.chains.length) add('warn', 'This address has never been used', 'It has sent nothing and holds no ETH on the six networks we read. That’s normal for a brand new wallet, and it’s also what a wrong address looks like. Send a small amount first.');
    }
    if (mine?.status === 'unseen') add('warn', 'Sending will reveal your key', `The key of ${short(from)} hasn’t been seen on any network we read. Your first transaction puts it on record for good. If these are long-term savings, think about using another wallet to send.`);
    return { to: withCheck(to), findings };
  }

  // The slow part: the wallet's own history. A lookalike only counts beside an address this wallet really sent to,
  // since scammers can add fake transfers to anyone's history.
  async function history({ to, from }, onStep) {
    const { logs, since } = await activity.scan(from, onStep);
    const sends = logs.filter((l) => l.topics[0] === TOPICS.transfer && l.topics.length >= 3).map((l) => ({ to: addressIn(l.topics[2]), tx: l.tx })).reverse();
    const mine = new Map();
    const really = async (tx) => {
      if (!mine.has(tx)) mine.set(tx, call(RECORDS, 'eth_getTransactionByHash', [tx], { tries: 3 }).then((t) => t?.from?.toLowerCase() === from.toLowerCase()));
      return mine.get(tx);
    };
    const target = to.toLowerCase();
    let gaps = since !== null;
    const firstReal = async (list) => {
      for (const s of list.slice(0, 12)) {
        try {
          if (await really(s.tx)) return s;
        } catch {
          gaps = true;
        }
      }
      return null;
    };
    const before = await firstReal(sends.filter((s) => s.to === target));
    if (before) return { findings: [{ tone: 'good', title: 'You’ve sent tokens here before', text: 'This wallet has sent tokens to exactly this address.' }], complete: true };
    const twin = await firstReal(sends.filter((s) => lookalike(s.to, target)));
    if (twin) return { findings: [{ tone: 'stop', title: 'This is a lookalike of an address you’ve used', text: `You’ve sent tokens to ${withCheck(twin.to)}. This one starts and ends the same way, but the middle is different. That’s a common scam.` }], complete: true };
    return { findings: [{ tone: gaps ? 'warn' : 'plain', title: gaps ? 'We couldn’t read all of your history' : 'You haven’t sent tokens here before', text: `${gaps ? 'What we did read has no token sent to this address, and no lookalike of it.' : 'It doesn’t look like any address you’ve sent tokens to either.'} We can’t see past sends of plain ETH.` }], complete: !gaps };
  }

  // What the wallet could send: ETH, and the tokens we know by address, so that a fake with the same name is never offered
  async function holdings(address) {
    const known = new Map([...CHAIN.tokens, ...listed()].map((t) => [t.address.toLowerCase(), t.symbol]));
    const tokens = [...known.keys()];
    const [eth, answers] = await Promise.all([
      call(CHAIN.rpcs, 'eth_getBalance', [address, 'latest']),
      all(tokens.flatMap((to) => [{ to, data: `0x70a08231${word(address)}` }, { to, data: '0x313ce567' }])),
    ]);
    const held = tokens.flatMap((t, i) => {
      const [balance, decimals] = answers.slice(i * 2, i * 2 + 2);
      if (!balance || !decimals || !wordAt(balance, 0)) return [];
      const places = Number(wordAt(decimals, 0));
      return places > 36 ? [] : [{ address: t, symbol: known.get(t), decimals: places, balance: wordAt(balance, 0).toString(), text: amountText(wordAt(balance, 0), places) }];
    });
    return { assets: [{ address: null, symbol: 'ETH', decimals: 18, balance: BigInt(eth).toString(), text: amountText(BigInt(eth), 18) }, ...held] };
  }
  return { check, history, holdings };
}
