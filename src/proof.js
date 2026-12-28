// The token proof page: what has been published about the token (content/token-proof.json), beside what the network shows now.
import { readFile } from 'node:fs/promises';
import { isAddress } from './checker.js';

const text = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : null);
const link = (v) => (typeof v === 'string' && /^https:\/\/\S+$/.test(v) ? v : null);

export function parseProof(source) {
  const f = JSON.parse(source);
  return {
    updated: text(f.updated),
    supply: text(f.supply),
    launch: text(f.launch),
    fees: text(f.fees),
    wallets: (Array.isArray(f.wallets) ? f.wallets : []).filter((w) => text(w?.name)).map((w) => ({
      name: text(w.name),
      address: isAddress(w.address) ? w.address : null,
      share: text(w.share),
      unlocks: text(w.unlocks),
    })),
    liquidity: { amount: text(f.liquidity?.amount), lockedUntil: text(f.liquidity?.lockedUntil), link: link(f.liquidity?.link) },
  };
}

// `token` is null until the token is live. A part the network didn't answer for is null, never guessed.
export async function buildProof({ file, token, network, check, keyOf, read = () => readFile(file, 'utf8') }) {
  const facts = parseProof(await read());
  const quietly = (promise) => Promise.resolve(promise).catch(() => null);
  const supply = token ? await quietly(token.supply()) : null;
  const [control, wallets] = await Promise.all([
    token ? quietly(check(token.address)) : null,
    Promise.all(facts.wallets.map(async (w) => {
      if (!w.address) return { ...w, holds: null, percent: null, key: null };
      const [units, key] = await Promise.all([token ? quietly(token.balance(w.address)) : null, quietly(keyOf(w.address))]);
      return {
        ...w,
        holds: units === null ? null : token.format(units),
        percent: units !== null && supply ? Number((units * 10_000n) / supply) / 100 : null,
        key: key?.status ?? null,
      };
    })),
  ]);
  const found = control?.tokens.find((n) => n.id === network.id);
  return {
    ...facts,
    network: network.name,
    checkedAt: new Date().toISOString(),
    token: token && { address: token.address, symbol: token.symbol, supply: supply === null ? null : token.format(supply), explorer: `${network.explorer}/token/${token.address}` },
    wallets,
    control: found ? { status: found.status, score: found.score, codeCanChange: found.upgradeable } : null,
  };
}
