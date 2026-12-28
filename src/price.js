// The VeilCheck token's price in US dollars, used with the price of ETH to work out how many tokens the holder minimum comes to.
// GeckoTerminal prices launchpad tokens from their first trades. DEX Screener is the backup.
import { TOKEN_NETWORK } from './token-network.js';

const FRESH = 5 * 60_000;
const PAUSE = 30_000; // between tries while neither service answers
const KEEP = 6 * 60 * 60_000; // how long the last price may stand in when neither service answers

const SOURCES = [
  {
    url: (a) => `https://api.geckoterminal.com/api/v2/networks/${TOKEN_NETWORK.priceSlug}/tokens/${a}`,
    read: (body, a) => (body?.data?.attributes?.address?.toLowerCase() === a ? body.data.attributes.price_usd : null),
  },
  {
    url: (a) => `https://api.dexscreener.com/token-pairs/v1/${TOKEN_NETWORK.priceSlug}/${a}`,
    // The pool with the most money in it is the hardest one to push around.
    read: (body, a) =>
      (Array.isArray(body) ? body : [])
        .filter((p) => p.baseToken?.address?.toLowerCase() === a)
        .sort((x, y) => (y.liquidity?.usd ?? 0) - (x.liquidity?.usd ?? 0))[0]?.priceUsd,
  },
];

export function createPrice({ address, fetchFn = fetch, now = Date.now }) {
  const token = address.toLowerCase();
  let last = { at: -Infinity, usd: null };
  let failedAt = -Infinity;
  let asking = null;

  async function ask() {
    for (const { url, read } of SOURCES) {
      try {
        const res = await fetchFn(url(token), { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
        const usd = res.ok ? Number(read(await res.json(), token)) : NaN;
        if (usd > 0 && Number.isFinite(usd)) {
          last = { at: now(), usd };
          return usd;
        }
      } catch {
        /* try the next one */
      }
    }
    failedAt = now();
    return standIn();
  }

  function standIn() {
    if (last.usd && now() - last.at < KEEP) return last.usd;
    throw Object.assign(new Error('the token’s price couldn’t be read'), { noPrice: true });
  }

  return () => {
    if (now() - last.at < FRESH) return Promise.resolve(last.usd);
    if (now() - failedAt < PAUSE) return Promise.resolve().then(standIn);
    asking ??= ask().finally(() => (asking = null));
    return asking;
  };
}
